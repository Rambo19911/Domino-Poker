import { entryIdOf } from "./classicLedger.js";
import { startMatch } from "./match.js";
import type {
  Abandoned,
  CloseReason,
  CountdownRoom,
  OpenSeat,
  Player,
  PlayerId,
  ReadySeat,
  RematchRoom,
  RematchSeat,
  ReservedSeat,
  Room,
  RoomBase,
  Seat,
  Seats,
  TakenSeat,
  WaitingRoom
} from "./room.js";
import { ROOM_TIMES } from "./roomConfig.js";
import type { Effect, Step } from "./roomEvents.js";
import { base, closedRoom, refuse, same, seatOf, SEATS, step, withSeat } from "./roomParts.js";

/**
 * The rooms before a match: `WAITING`, `COUNTDOWN`, `REMATCH`. Each change
 * builds the new seats and lets `arrange` say which of the three the room is
 * in now, so that rule lives in one place: a rematch stays one while no seat
 * is free; otherwise four ready seats count down and anything less waits.
 */

export type PreMatchRoom = WaitingRoom | CountdownRoom | RematchRoom;

const FREE: OpenSeat = { kind: "free" };
const BOT: OpenSeat = { kind: "bot" };

export function isPreMatch(room: Room): room is PreMatchRoom {
  return room.state === "WAITING" || room.state === "COUNTDOWN" || room.state === "REMATCH";
}

function isReady(seat: OpenSeat): seat is ReadySeat {
  return seat.kind === "bot" || seat.kind === "taken";
}

export function allReady(seats: Seats<OpenSeat>): seats is Seats<ReadySeat> {
  return seats.every(isReady);
}

function noneFree(seats: Seats<OpenSeat>): seats is Seats<RematchSeat> {
  return seats.every((seat) => seat.kind !== "free");
}

/** A new seat taking: its own entry id, and in a paid room a reserved seat and a debit (J10, 07 "Atslēgas"). */
export function entrySeat(room: RoomBase, player: Player, at: Seat): { readonly seat: ReservedSeat | TakenSeat; readonly effects: readonly Effect[] } {
  const entryId = entryIdOf(room.id, at, room.entries);
  if (room.fee === 0) {
    return { seat: { kind: "taken", player, entryId }, effects: [] };
  }
  return { seat: { kind: "reserved", player, entryId }, effects: [{ kind: "debit", entryId, userId: player.id, amount: room.fee }] };
}

export function arrange(room: PreMatchRoom, next: RoomBase, seats: Seats<OpenSeat>, effects: readonly Effect[], now: number): Step<Room> {
  if (room.state === "REMATCH" && noneFree(seats)) {
    return rematchOrStart({ ...next, state: "REMATCH", seats, ownerGoneAt: room.ownerGoneAt, startsAt: room.startsAt }, effects, now);
  }
  if (room.state !== "REMATCH" && allReady(seats)) {
    const startsAt = room.state === "COUNTDOWN" ? room.startsAt : now + ROOM_TIMES.countdownMs;
    return step({ ...next, state: "COUNTDOWN", seats, ownerGoneAt: room.ownerGoneAt, startsAt }, effects);
  }
  const expiresAt = room.state === "WAITING" ? room.expiresAt : now + ROOM_TIMES.waitingMs;
  return step({ ...next, state: "WAITING", seats, ownerGoneAt: room.ownerGoneAt, expiresAt }, effects);
}

/** A rematch starts when its 20 s are over and every fee is held; until then it goes on. */
export function rematchOrStart(room: RematchRoom, effects: readonly Effect[], now: number): Step<Room> {
  return allReady(room.seats) && room.startsAt <= now ? startMatch(room, room.seats, now, effects) : step(room, effects);
}

export function sit(room: WaitingRoom, player: Player, at: Seat, now: number): Step<Room> {
  if (seatOf(room.seats, player.id) !== undefined) {
    return refuse(room, player.id, "already_seated");
  }
  if (room.seats[at].kind !== "free") {
    return refuse(room, player.id, "seat_taken");
  }
  if (room.fee > 0 && !player.registered) {
    return refuse(room, player.id, "guests_free_only");
  }
  const taking = entrySeat(room, player, at);
  return arrange(room, { ...base(room), entries: room.entries + 1 }, withSeat(room.seats, at, taking.seat), taking.effects, now);
}

export function addBot(room: WaitingRoom, player: Player, at: Seat, now: number): Step<Room> {
  if (player.id !== room.owner) {
    return refuse(room, player.id, "not_owner");
  }
  if (room.seats[at].kind !== "free") {
    return refuse(room, player.id, "seat_taken");
  }
  return arrange(room, base(room), withSeat(room.seats, at, BOT), [], now);
}

export function removeBot(room: PreMatchRoom, player: Player, at: Seat, now: number): Step<Room> {
  if (player.id !== room.owner) {
    return refuse(room, player.id, "not_owner");
  }
  if (room.seats[at].kind !== "bot") {
    return refuse(room, player.id, "not_a_bot");
  }
  return arrange(room, base(room), withSeat(room.seats, at, FREE), [], now);
}

/** What freeing a seat does to its money: a held fee is refunded now, a debit in flight when it settles. */
function release(room: RoomBase, seat: OpenSeat): { readonly effects: readonly Effect[]; readonly abandoned: readonly Abandoned[] } {
  if (seat.kind === "reserved") {
    return { effects: [], abandoned: [{ entryId: seat.entryId, userId: seat.player.id }] };
  }
  if (seat.kind === "taken" && room.fee > 0) {
    return { effects: [{ kind: "refund", entryId: seat.entryId, userId: seat.player.id, amount: room.fee }], abandoned: [] };
  }
  return { effects: [], abandoned: [] };
}

function vacate(room: PreMatchRoom, at: Seat, now: number): Step<Room> {
  const released = release(room, room.seats[at]);
  const next = { ...base(room), abandoned: [...room.abandoned, ...released.abandoned] };
  return arrange(room, next, withSeat(room.seats, at, FREE), released.effects, now);
}

/** Leaving before a match: the owner closes the room (J4); anyone else frees their seat and gets their fee back. */
export function leave(room: PreMatchRoom, playerId: PlayerId, now: number): Step<Room> {
  if (playerId === room.owner) {
    return closeBeforeMatch(room, "owner_left");
  }
  const at = seatOf(room.seats, playerId);
  return at === undefined ? refuse(room, playerId, "not_seated") : vacate(room, at, now);
}

/** J4, K1, K2: anyone but the owner as leaving; the owner gets 10 s. */
export function disconnect(room: PreMatchRoom, playerId: PlayerId, now: number): Step<Room> {
  if (playerId === room.owner) {
    return room.ownerGoneAt === null ? step({ ...room, ownerGoneAt: now + ROOM_TIMES.ownerGraceMs }) : same(room);
  }
  const at = seatOf(room.seats, playerId);
  return at === undefined ? same(room) : vacate(room, at, now);
}

function reservedAt(seats: Seats<OpenSeat>, entryId: string): { readonly at: Seat; readonly seat: ReservedSeat } | undefined {
  for (const at of SEATS) {
    const seat = seats[at];
    if (seat.kind === "reserved" && seat.entryId === entryId) {
      return { at, seat };
    }
  }
  return undefined;
}

/** `ENTRY_SETTLED` for a reserved seat: taken, or free again with `insufficient_coins` (K8). An owner who cannot pay has no seat, so the room closes. */
export function settleSeat(room: WaitingRoom | RematchRoom, entryId: string, ok: boolean, now: number): Step<Room> {
  const found = reservedAt(room.seats, entryId);
  if (found === undefined) {
    return same(room);
  }
  const { at, seat } = found;
  if (ok) {
    return arrange(room, base(room), withSeat(room.seats, at, { kind: "taken", player: seat.player, entryId }), [], now);
  }
  const refused: readonly Effect[] = [{ kind: "reject", playerId: seat.player.id, code: "insufficient_coins" }];
  const seats = withSeat(room.seats, at, FREE);
  return seat.player.id === room.owner ? closeBeforeMatch(room, "owner_left", seats, refused) : arrange(room, base(room), seats, refused, now);
}

/** Every held fee refunded, every debit in flight left to be refunded when it settles. */
export function closeBeforeMatch(room: PreMatchRoom, reason: CloseReason, seats: Seats<OpenSeat> = room.seats, before: readonly Effect[] = []): Step<Room> {
  const released = seats.map((seat) => release(room, seat));
  const abandoned = [...room.abandoned, ...released.flatMap((one) => one.abandoned)];
  return step(closedRoom(room, reason, abandoned), [...before, ...released.flatMap((one) => one.effects)]);
}
