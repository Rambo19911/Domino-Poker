import { pauseAfterStrike } from "@domino-poker/shared";

import type { StepResult } from "./GameDirector.js";

/** The tempo at which the server plays the moves it makes itself. */
export interface Pace {
  /** Between one server-made step and the next. */
  readonly botPaceMs: number;
  /** How long a finished trick stays on the table. */
  readonly trickPauseMs: number;
}

/**
 * How long to wait before the step that follows `step`. One rule for every
 * table the server paces: multiplayer rooms and Weekly Cup tables.
 */
export function pacingDelayAfter(step: Pick<StepResult, "status" | "trickComplete">, pace: Pace): number {
  if (step.trickComplete) return pace.trickPauseMs;
  if (step.status === "bot-turn-started") return Math.max(0, Math.round(pace.botPaceMs * 0.4));
  return pace.botPaceMs;
}

/**
 * `delayMs`, or longer while a tile that Lightning turned up is still being shown. Only
 * a move the server makes for a seat waits for that, so only once its turn is open, and
 * no longer than the turn's clock runs: before that the turn may turn out to be a person's.
 */
export function nextStepDelay(
  delayMs: number,
  { turn, struckAt }: { readonly turn: { readonly deadlineAt: number } | undefined; readonly struckAt: number | undefined },
  now: number
): number {
  if (turn === undefined || struckAt === undefined) return delayMs;
  return Math.max(delayMs, Math.min(pauseAfterStrike(delayMs, now - struckAt), turn.deadlineAt - now));
}
