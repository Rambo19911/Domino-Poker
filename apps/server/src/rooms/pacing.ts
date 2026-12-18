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
