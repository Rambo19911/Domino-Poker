import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

/**
 * Every room timing in one place (design 05). The two countdowns are the
 * core's, so the rules dialog and the room cannot disagree about them.
 */
export const ROOM_TIMES = Object.freeze({
  /** J5: from a full table to the match. */
  countdownMs: CLASSIC_CONFIG.countdownMs,
  /** J9: "Play again" countdown. */
  rematchMs: CLASSIC_CONFIG.rematchCountdownMs,
  /** J4, K2: how long a room waits for its disconnected owner before a match. */
  ownerGraceMs: 10_000,
  /** J13: how long the owner may take to choose after a match; J14: with no owner, how long its result is shown. */
  decisionMs: 30_000,
  /** K13: how long a room may wait for players. */
  waitingMs: 60 * 60_000
} as const);
