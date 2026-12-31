import { matchIdOf, payoutRef } from "./classicLedger.js";
import { decidePayout } from "./payout.js";
import type { CloseReason, CountdownRoom, HumanSeat, LastResultRoom, LastResultSeat, MatchPayout, MatchSeat, PlayerId, PlayingRoom, ReadySeat, RematchRoom, ResultRoom, ResultSeat, Room, Seat, Seats } from "./room.js";
import { ROOM_TIMES } from "./roomConfig.js";
import type { Effect, MatchPlayer, RoomEvent, Step } from "./roomEvents.js";
import { base, closedRoom, findSeat, mapSeats, refuse, same, SEATS, step, withSeat } from "./roomParts.js";

/**
 * A room while its match is played (`PLAYING`) and how a match begins and ends.
 * The pot is fixed when the match starts: every held fee, and nothing else.
 */

type MatchEnd = Extract<RoomEvent, { readonly type: "MATCH_ENDED" }>;

/** The countdown or the rematch is over: the held fees become the pot, no coins move (07, "Viens modelis"). */
export function startMatch(room: CountdownRoom | RematchRoom, seats: Seats<ReadySeat>, before: readonly Effect[]): Step<Room> {
  const matches = room.matches + 1;
  const matchId = matchIdOf(room.id, matches);
  const away = room.ownerGoneAt === null ? undefined : room.owner;
  const matchSeats = mapSeats(seats, (seat): MatchSeat => (seat.kind === "bot" ? seat : { kind: "human", player: seat.player, entryId: seat.entryId, connected: seat.player.id !== away }));
  const entryIds = humanEntries(matchSeats);
  const pot = room.fee * entryIds.length;
  const next: PlayingRoom = { ...base(room), matches, state: "PLAYING", seats: matchSeats, pot };
  const bank: readonly Effect[] = pot > 0 ? [{ kind: "bank", matchId, entryIds, pot }] : [];
  const players = mapSeats(matchSeats, (seat): MatchPlayer => (seat.kind === "human" ? { kind: "human", playerId: seat.player.id, registered: seat.player.registered } : { kind: "bot" }));
  const autopilot = SEATS.filter((at) => isAway(matchSeats, at)).map((at): Effect => ({ kind: "autopilot", matchId, seat: at, on: true }));
  return step(next, [...before, ...bank, { kind: "startMatch", matchId, rules: room.rules, target: room.target, players }, ...autopilot]);
}

function humanEntries(seats: Seats<MatchSeat>): readonly string[] {
  return seats.flatMap((seat) => (seat.kind === "human" ? [seat.entryId] : []));
}

function isAway(seats: Seats<MatchSeat>, at: Seat): boolean {
  const seat = seats[at];
  return seat.kind === "human" && !seat.connected;
}

function humanOf(room: PlayingRoom, playerId: PlayerId): { readonly at: Seat; readonly seat: HumanSeat } | undefined {
  return findSeat(room.seats, (seat: MatchSeat): seat is HumanSeat => seat.kind === "human" && seat.player.id === playerId);
}

function currentMatch(room: PlayingRoom): string {
  return matchIdOf(room.id, room.matches);
}

/** J9, J14: "Leave" in a match loses the fee, which stays in the pot, and a bot plays the seat to the end. */
export function leaveMatch(room: PlayingRoom, playerId: PlayerId): Step<Room> {
  const found = humanOf(room, playerId);
  if (found === undefined) {
    return refuse(room, playerId, "not_seated");
  }
  const matchId = currentMatch(room);
  const forfeit: readonly Effect[] = room.fee > 0 ? [{ kind: "forfeit", matchId, entryId: found.seat.entryId }] : [];
  const seats = withSeat<MatchSeat>(room.seats, found.at, { kind: "leaverBot" });
  return step({ ...room, seats }, [...forfeit, { kind: "botTakesOver", matchId, seat: found.at }]);
}

/** J15, K3: a disconnect is not leaving: autopilot plays the seat, which stays theirs; back, they play again. */
export function setConnected(room: PlayingRoom, playerId: PlayerId, connected: boolean): Step<Room> {
  const found = humanOf(room, playerId);
  if (found === undefined || found.seat.connected === connected) {
    return same(room);
  }
  const seats = withSeat<MatchSeat>(room.seats, found.at, { ...found.seat, connected });
  return step({ ...room, seats }, [{ kind: "autopilot", matchId: currentMatch(room), seat: found.at, on: !connected }]);
}

/**
 * The match is over: every banked fee is settled first, then the payout,
 * then what burns (07, "Turēšana"). Then the room keeps what the pot came to,
 * to show it: in `RESULT`, where the owner chooses and leavers' bots and the
 * absent lose their seats; or, when the owner left the match (J14), in the
 * room's last result.
 */
export function endMatch(room: PlayingRoom, end: MatchEnd, now: number): Step<Room> {
  const { matchId } = end;
  if (matchId !== currentMatch(room)) {
    return same(room);
  }
  const money = settle(room, end);
  const owner = humanOf(room, room.owner);
  return step(owner === undefined ? lastResultOf(room, money.payout, now) : result(room, owner.seat, money.payout, now), money.effects);
}

/** Eligible: a registered human who did not leave, is connected at the end (07, J15) and still has an account. */
function isEligible(seat: MatchSeat, deleted: readonly PlayerId[]): seat is HumanSeat {
  return seat.kind === "human" && seat.connected && seat.player.registered && !deleted.includes(seat.player.id);
}

/** The pot's end, decided once: the effects that pay it, and the same shares seat by seat for the room to show. */
function settle(room: PlayingRoom, { matchId, standings, deleted }: MatchEnd): { readonly effects: readonly Effect[]; readonly payout: MatchPayout | null } {
  if (room.pot === 0) {
    return { effects: [], payout: null };
  }
  const entryIds = humanEntries(room.seats);
  const banked: readonly Effect[] = entryIds.length > 0 ? [{ kind: "settleBank", matchId, entryIds }] : [];
  const eligible = standings.flatMap((at, place) => {
    const seat = room.seats[at];
    return isEligible(seat, deleted) ? [{ place, who: { at, userId: seat.player.id } }] : [];
  });
  const { shares, burned } = decidePayout(room.pot, eligible);
  const paid = shares.map(({ who, amount }): Effect => ({ kind: "payout", matchId, ref: payoutRef(matchId, who.at), userId: who.userId, amount }));
  const burn: readonly Effect[] = burned > 0 ? [{ kind: "burn", matchId, amount: burned }] : [];
  const bySeat = mapSeats(room.seats, (_seat, at) => shares.find((share) => share.who.at === at)?.amount ?? 0);
  return { effects: [...banked, ...paid, ...burn], payout: { shares: bySeat, burned } };
}

function result(room: PlayingRoom, owner: HumanSeat, payout: MatchPayout | null, now: number): ResultRoom {
  const seats = mapSeats(room.seats, (seat): ResultSeat => afterMatch(seat, room.owner));
  const ownerGoneAt = owner.connected ? null : now + ROOM_TIMES.ownerGraceMs;
  return { ...base(room), state: "RESULT", seats, ownerGoneAt, decideBy: now + ROOM_TIMES.decisionMs, payout };
}

/** J14: the result of a match its owner left. It is shown for as long as an owner would have had to choose; nobody sits down after it, so a leaver's bot keeps its seat. */
function lastResultOf(room: PlayingRoom, payout: MatchPayout | null, now: number): LastResultRoom {
  const seats = mapSeats(room.seats, (seat): LastResultSeat => (seat.kind === "leaverBot" ? seat : afterMatch(seat, room.owner)));
  return { ...base(room), state: "LAST_RESULT", seats, closesAt: now + ROOM_TIMES.decisionMs, payout };
}

/** J11: a leaver's bot frees its seat for the next match; J15: so does an absent player, except the owner, who has the RESULT row's 10 s. */
function afterMatch(seat: MatchSeat, owner: PlayerId): ResultSeat {
  if (seat.kind === "human" && (seat.connected || seat.player.id === owner)) {
    return { kind: "seated", player: seat.player };
  }
  return seat.kind === "bot" ? seat : { kind: "free" };
}

/** J22, K10, K11: the match is cancelled; every banked fee is refunded; a leaver's forfeited fee is not, so it burns. */
export function cancelMatch(room: PlayingRoom, reason: CloseReason): Step<Room> {
  const matchId = currentMatch(room);
  const humans = room.seats.flatMap((seat) => (seat.kind === "human" ? [seat] : []));
  const refunds = room.fee > 0 ? humans.map((seat): Effect => ({ kind: "refund", entryId: seat.entryId, userId: seat.player.id, amount: room.fee })) : [];
  const burned = room.pot - room.fee * humans.length;
  const burn: readonly Effect[] = burned > 0 ? [{ kind: "burn", matchId, amount: burned }] : [];
  return step(closedRoom(room, reason), [{ kind: "cancelMatch", matchId }, ...refunds, ...burn]);
}
