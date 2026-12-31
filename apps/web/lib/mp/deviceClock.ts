import type { RoomSummary, ServerEvent } from "@domino-poker/shared";

/** By how much a message may say less than the ones before it and still only have been longer on its way. */
const STEADY_MS = 1_000;

/**
 * The server's clock minus this device's, once `event` has come. A message says it too small by the time it was on its
 * way, so the largest is the truest, and a clock on the screen does not go back when one comes late. One that says much
 * less is believed: the device's clock was put forward, or the server's back. `held`: what it was before; undefined: nothing has said it yet.
 */
export function aheadAfter(held: number | undefined, event: ServerEvent, now: number): number | undefined {
  if (!("serverNow" in event)) return held;
  const said = event.serverNow - now;
  return held === undefined || said > held || held - said > STEADY_MS ? said : held;
}

/**
 * The event with every instant that the page counts to moved onto this device's clock. The client does it as the event
 * comes in: behind it no instant of the view is the server's. What is not moved is not counted to: when a line of the
 * chat was written, and the turn in `TURN_STARTED`, of which only the name is read (its clock is the snapshot's).
 */
export function onDeviceClock(event: ServerEvent, ahead: number): ServerEvent {
  switch (event.type) {
    case "ROOM_LIST":
    case "LOBBY_STATE":
      return { ...event, rooms: event.rooms.map((room) => roomHere(room, ahead)) };
    case "ROOM_CREATED":
    case "ROOM_JOINED":
    case "ROOM_VIEW":
      return { ...event, room: roomHere(event.room, ahead) };
    case "GAME_STARTING":
      return { ...event, startsAt: event.startsAt - ahead };
    case "STATE_SNAPSHOT": {
      const { deadlineAt } = event.snapshot;
      return deadlineAt === undefined ? event : { ...event, snapshot: { ...event.snapshot, deadlineAt: deadlineAt - ahead } };
    }
    default:
      return event;
  }
}

const roomHere = <Room extends RoomSummary>(room: Room, ahead: number): Room => ({ ...room, createdAt: room.createdAt - ahead, expiresAt: room.expiresAt - ahead });
