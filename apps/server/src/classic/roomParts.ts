import type { Abandoned, ClosedRoom, CloseReason, MatchSeat, OpenSeat, PlayerId, ResultSeat, Room, RoomBase, Seat, Seats } from "./room.js";
import type { Effect, RejectCode, Step } from "./roomEvents.js";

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

/** The seat of `playerId`, if they hold one. */
export function seatOf(seats: Seats<AnySeat>, playerId: PlayerId): Seat | undefined {
  return SEATS.find((at) => {
    const seat = seats[at];
    return "player" in seat && seat.player.id === playerId;
  });
}

export function withSeat<S>(seats: Seats<S>, at: Seat, value: S): Seats<S> {
  const pick = (index: Seat): S => (index === at ? value : seats[index]);
  return [pick(0), pick(1), pick(2), pick(3)];
}

export function closedRoom(room: Room, reason: CloseReason, abandoned: readonly Abandoned[] = room.abandoned): ClosedRoom {
  return { ...base(room), abandoned, state: "CLOSED", reason };
}

export function step(room: Room, effects: readonly Effect[] = []): Step<Room> {
  return { room, effects };
}
