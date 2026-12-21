import type { Abandoned, ClosedRoom, CloseReason, LastResultRoom, LastResultSeat, MatchPayout, MatchSeat, OpenSeat, PlayerId, ResultSeat, Room, RoomBase, Seat, Seats } from "./room.js";
import { ROOM_TIMES } from "./roomConfig.js";
import type { Effect, RejectCode, Step } from "./roomEvents.js";

type PreMatchRoom = Extract<Room, { readonly state: "WAITING" | "COUNTDOWN" | "REMATCH" }>;
type ResultRoom = Extract<Room, { readonly state: "RESULT" }>;

/** Small pieces every room state uses. */

export function base(room: Room): RoomBase {
  const { id, owner, target, fee, entries, matches, abandoned } = room;
  return { id, owner, target, fee, entries, matches, abandoned };
}

export function same(room: Room): Step<Room> {
  return { room, effects: [] };
}

export function refuse(room: Room, playerId: PlayerId, code: RejectCode): Step<Room> {
  return { room, effects: [{ kind: "reject", playerId, code }] };
}

export const SEATS: readonly Seat[] = [0, 1, 2, 3];

type AnySeat = OpenSeat | MatchSeat | ResultSeat;

/** The first seat that `matches`, with the seat narrowed to what it matched. */
export function findSeat<S, T extends S>(seats: Seats<S>, matches: (seat: S) => seat is T): { readonly at: Seat; readonly seat: T } | undefined {
  for (const at of SEATS) {
    const seat = seats[at];
    if (matches(seat)) {
      return { at, seat };
    }
  }
  return undefined;
}

/** The seat of `playerId`, if they hold one. */
export function seatOf(seats: Seats<AnySeat>, playerId: PlayerId): Seat | undefined {
  return SEATS.find((at) => {
    const seat = seats[at];
    return "player" in seat && seat.player.id === playerId;
  });
}

export function mapSeats<A, B>(seats: Seats<A>, map: (seat: A, at: Seat) => B): Seats<B> {
  return [map(seats[0], 0), map(seats[1], 1), map(seats[2], 2), map(seats[3], 3)];
}

export function withSeat<S>(seats: Seats<S>, at: Seat, value: S): Seats<S> {
  return mapSeats(seats, (seat, index) => (index === at ? value : seat));
}

export function closedRoom(room: Room, reason: CloseReason, abandoned: readonly Abandoned[] = room.abandoned): ClosedRoom {
  return { ...base(room), abandoned, state: "CLOSED", reason };
}

/** J14: a last result is there for those still seated to see; with nobody seated, the room is closed. */
export function lastResult(room: Room, seats: Seats<LastResultSeat>, closesAt: number, payout: MatchPayout | null): LastResultRoom | ClosedRoom {
  const seen = seats.some((seat) => seat.kind === "seated");
  return seen ? { ...base(room), state: "LAST_RESULT", seats, closesAt, payout } : closedRoom(room, "owner_left");
}

/** J4 and the RESULT row: the room waits 10 s for its disconnected owner; a second disconnect does not move them. */
export function ownerAway(room: PreMatchRoom | ResultRoom, now: number): Step<Room> {
  return room.ownerGoneAt === null ? step({ ...room, ownerGoneAt: now + ROOM_TIMES.ownerGraceMs }) : same(room);
}

export function step(room: Room, effects: readonly Effect[] = []): Step<Room> {
  return { room, effects };
}
