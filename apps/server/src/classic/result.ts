import { entrySeat, noneFree } from "./preMatch.js";
import type { LastResultRoom, LastResultSeat, OpenSeat, Player, PlayerId, ResultRoom, ResultSeat, Room, Seat } from "./room.js";
import { ROOM_TIMES } from "./roomConfig.js";
import type { Effect, Step } from "./roomEvents.js";
import { base, closedRoom, lastResult, mapSeats, ownerAway, refuse, same, seatOf, step, withSeat } from "./roomParts.js";

/**
 * A room after its match. Every fee of the match is settled, so no seat holds
 * money. In `RESULT` the owner chooses "Play again" or "Leave" within 30 s
 * (J9, J13). The last result of a match its owner left (J14) has no owner and
 * so no choice: it is only shown. In both, anyone seated may go at any time
 * (J12).
 */

type AfterMatchRoom = ResultRoom | LastResultRoom;

const FREE: ResultSeat = { kind: "free" };

/** The owner's "Leave" closes the room; anyone else's frees their seat. */
export function leaveResult(room: ResultRoom, playerId: PlayerId): Step<Room> {
  return playerId === room.owner ? step(closedRoom(room, "owner_left")) : leaveSeat(room, playerId);
}

/** K6: anyone but the owner as leaving; the owner gets 10 s (the RESULT row of "Īpašnieks atslēdzas"). */
export function disconnectResult(room: ResultRoom, playerId: PlayerId, now: number): Step<Room> {
  return playerId === room.owner ? ownerAway(room, now) : dropSeat(room, playerId);
}

/** J12: whoever is seated after a match may go; their seat is free. */
export function leaveSeat(room: AfterMatchRoom, playerId: PlayerId): Step<Room> {
  const at = seatOf(room.seats, playerId);
  return at === undefined ? refuse(room, playerId, "not_seated") : step(withoutSeat(room, at));
}

/** K6: a disconnect after a match is as leaving. */
export function dropSeat(room: AfterMatchRoom, playerId: PlayerId): Step<Room> {
  const at = seatOf(room.seats, playerId);
  return at === undefined ? same(room) : step(withoutSeat(room, at));
}

/** The room with the seat free. A last result is over with its last person (J14). */
function withoutSeat(room: AfterMatchRoom, at: Seat): Room {
  if (room.state === "RESULT") {
    return { ...room, seats: withSeat(room.seats, at, FREE) };
  }
  return lastResult(room, withSeat<LastResultSeat>(room.seats, at, FREE), room.closesAt, room.payout);
}

/**
 * "Play again": everyone still seated takes a new seat taking, with a new
 * fee in a paid room (J9, J10). A full table counts down 20 s (`REMATCH`);
 * a table with a free seat waits for players (`WAITING`).
 */
export function playAgain(room: ResultRoom, player: Player, now: number): Step<Room> {
  if (player.id !== room.owner) {
    return refuse(room, player.id, "not_owner");
  }
  let entries = room.entries;
  const effects: Effect[] = [];
  const seats = mapSeats(room.seats, (seat, at): OpenSeat => {
    if (seat.kind !== "seated") {
      return seat;
    }
    const taking = entrySeat({ ...base(room), entries }, seat.player, at);
    entries += 1;
    effects.push(...taking.effects);
    return taking.seat;
  });
  const next = { ...base(room), entries, ownerGoneAt: room.ownerGoneAt };
  if (noneFree(seats)) {
    return step({ ...next, state: "REMATCH", seats, startsAt: now + ROOM_TIMES.rematchMs }, effects);
  }
  return step({ ...next, state: "WAITING", seats, expiresAt: now + ROOM_TIMES.waitingMs }, effects);
}
