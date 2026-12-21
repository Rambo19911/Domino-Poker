import type { Seat } from "./room.js";
import type { MatchPlayer } from "./roomEvents.js";

/**
 * The tables, as the rooms drive them (slice 6c builds them). A room starts a
 * match, hands a leaver's seat to a bot, turns a seat's autopilot on and off,
 * and cancels a match; the table tells the rooms when the match is over
 * (`ClassicRooms.matchEnded`).
 */
export interface MatchStart {
  readonly roomId: string;
  readonly matchId: string;
  readonly seed: string;
  readonly target: number;
  readonly players: readonly MatchPlayer[];
}

export interface ClassicMatches {
  start(match: MatchStart): void;
  botTakesOver(matchId: string, seat: Seat): void;
  autopilot(matchId: string, seat: Seat, on: boolean): void;
  cancel(matchId: string): void;
}

/**
 * Slice 6b has no table yet: a match it starts is never played, so it never
 * ends and pays nobody; its room waits until it is closed, and a restart
 * refunds its bank. `CLASSIC_MODE` stays off until slice 6c replaces this.
 */
export const NO_TABLES: ClassicMatches = Object.freeze({
  start: () => undefined,
  botTakesOver: () => undefined,
  autopilot: () => undefined,
  cancel: () => undefined
});
