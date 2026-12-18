import type { cup } from "@domino-poker/shared";

import type { CupFailure } from "./cupApi";

/**
 * When the client asks the server for the cup again. Pure, so every rule of it
 * is a test: never while the page is hidden, slowly in the lobby, fast only
 * for an open arena near the start or while the cup runs, and at the two
 * instants the cup changes by the clock.
 *
 * The server allows 1200 views an hour; the fastest pace here is 720.
 */
export const POLL = {
  lobbyMs: 30_000,
  liveMs: 5_000,
  /** How long before the start an open arena begins to ask at the live pace. */
  nearStartMs: 20 * 60_000,
  /** A server without a cup is asked rarely: one may be switched on. */
  absentMs: 5 * 60_000,
  rateLimitedMs: 60_000,
  /** Asked this long after an instant, so the server's clock has passed it too. */
  afterInstantMs: 300
} as const;

export interface PollInput {
  /** The page is visible. */
  readonly visible: boolean;
  /** The lobby is the screen shown. */
  readonly lobby: boolean;
  readonly arenaOpen: boolean;
  /** `unknown` before the first answer, `absent` where the server has no cup. */
  readonly cup:
    | "unknown"
    | "absent"
    | { readonly phase: cup.CupPhase; readonly startsAt: number; readonly checkInOpensAt: number };
  /** The server's clock. */
  readonly now: number;
  /** How the last request failed, if it did. */
  readonly failure: CupFailure | null;
}

/** Milliseconds until the next request, or null for "do not ask". */
export function nextPollDelay(input: PollInput): number | null {
  if (!input.visible || !input.lobby) {
    return null;
  }
  if (input.cup === "absent") {
    return POLL.absentMs;
  }
  const pace = input.cup === "unknown" ? POLL.lobbyMs : paceOf(input.cup, input.arenaOpen, input.now);
  if (input.failure === "rate_limited") {
    return Math.max(pace, POLL.rateLimitedMs);
  }
  if (input.cup === "unknown") {
    return pace;
  }
  const toInstant = [input.cup.checkInOpensAt, input.cup.startsAt]
    .map((instant) => instant - input.now)
    .filter((left) => left > 0)
    .map((left) => left + POLL.afterInstantMs);
  return Math.min(pace, ...toInstant);
}

function paceOf(known: Exclude<PollInput["cup"], string>, arenaOpen: boolean, now: number): number {
  if (known.phase === "starting") {
    return POLL.liveMs;
  }
  if (!arenaOpen) {
    return POLL.lobbyMs;
  }
  const beforeStart = known.phase === "registration" || known.phase === "check_in";
  const live = known.phase === "running" || (beforeStart && now >= known.startsAt - POLL.nearStartMs);
  return live ? POLL.liveMs : POLL.lobbyMs;
}
