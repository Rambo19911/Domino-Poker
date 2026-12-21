import type { CountdownRoom, ReadySeat, RematchRoom, Room, Seats } from "./room.js";
import type { Effect, Step } from "./roomEvents.js";

export function startMatch(_room: CountdownRoom | RematchRoom, _seats: Seats<ReadySeat>, _now: number, _before: readonly Effect[]): Step<Room> {
  throw new Error("not yet");
}
