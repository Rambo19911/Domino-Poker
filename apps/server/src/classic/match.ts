import { matchIdOf } from "./classicLedger.js";
import type { CountdownRoom, MatchSeat, PlayingRoom, ReadySeat, RematchRoom, Room, Seat, Seats } from "./room.js";
import type { Effect, MatchPlayer, Step } from "./roomEvents.js";
import { base, mapSeats, SEATS, step } from "./roomParts.js";

/**
 * A room while its match is played (`PLAYING`) and how a match begins and ends.
 * The pot is fixed when the match starts: every held fee, and nothing else.
 */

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
  const players = matchSeats.map((seat): MatchPlayer => (seat.kind === "human" ? { kind: "human", playerId: seat.player.id } : { kind: "bot" }));
  const autopilot = SEATS.filter((at) => isAway(matchSeats, at)).map((at): Effect => ({ kind: "autopilot", matchId, seat: at, on: true }));
  return step(next, [...before, ...bank, { kind: "startMatch", matchId, target: room.target, players }, ...autopilot]);
}

function humanEntries(seats: Seats<MatchSeat>): readonly string[] {
  return seats.flatMap((seat) => (seat.kind === "human" ? [seat.entryId] : []));
}

function isAway(seats: Seats<MatchSeat>, at: Seat): boolean {
  const seat = seats[at];
  return seat.kind === "human" && !seat.connected;
}
