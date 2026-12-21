import { entrySeat, noneFree } from "./preMatch.js";
import type { OpenSeat, Player, PlayerId, ResultRoom, ResultSeat, Room } from "./room.js";
import { ROOM_TIMES } from "./roomConfig.js";
import type { Effect, Step } from "./roomEvents.js";
import { base, closedRoom, mapSeats, refuse, same, seatOf, step, withSeat } from "./roomParts.js";

/**
 * A room after its match (`RESULT`). Every fee of the match is settled, so no
 * seat holds money. The owner chooses "Play again" or "Leave" within 30 s
 * (J9, J13); anyone else may go at any time (J12).
 */

const FREE: ResultSeat = { kind: "free" };

/** The owner's "Leave" closes the room; anyone else's frees their seat. */
export function leaveResult(room: ResultRoom, playerId: PlayerId): Step<Room> {
  if (playerId === room.owner) {
    return step(closedRoom(room, "owner_left"));
  }
  const at = seatOf(room.seats, playerId);
  return at === undefined ? refuse(room, playerId, "not_seated") : step({ ...room, seats: withSeat(room.seats, at, FREE) });
}

/** K6: anyone but the owner as leaving; the owner gets 10 s (the RESULT row of "Īpašnieks atslēdzas"). */
export function disconnectResult(room: ResultRoom, playerId: PlayerId, now: number): Step<Room> {
  if (playerId === room.owner) {
    return room.ownerGoneAt === null ? step({ ...room, ownerGoneAt: now + ROOM_TIMES.ownerGraceMs }) : same(room);
  }
  const at = seatOf(room.seats, playerId);
  return at === undefined ? same(room) : step({ ...room, seats: withSeat(room.seats, at, FREE) });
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
