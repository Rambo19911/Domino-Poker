/**
 * Weekly Cup: the one place where its numbers live.
 *
 * The rules page, the server and the client all read this object, so the text a
 * player sees cannot differ from what the server does. Durations are milliseconds.
 */

import type { StageName } from "./plan.js";

/** ISO weekday: Monday is 1, Sunday is 7. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** A start that repeats every week at the same wall-clock time. */
export interface WeeklyRule {
  readonly weekday: IsoWeekday;
  readonly hour: number;
  readonly minute: number;
}

export interface CupConfig {
  /** Coins taken on registration. */
  readonly entryFee: number;
  /** Coins the game adds to the prize pool whatever the field. */
  readonly guarantee: number;
  /** Smallest field that still plays; below it the cup is cancelled. */
  readonly minField: number;
  /** Seats at a table. The stage path in `plan` is built for exactly four. */
  readonly tableSize: 4;
  /**
   * Rounds a table plays, by what its stage is called. The later the stage, the
   * more rounds: fewer rounds leave more to the luck of the deal. Only `plan`
   * reads this; everything else reads the `rounds` of a stage.
   */
  readonly roundsByStage: Readonly<Record<StageName, number>>;
  /**
   * Minutes one round takes when people think about five seconds a move. Only
   * an estimate a lobby shows as "about": no table and no stage has a time limit.
   */
  readonly estimatedRoundMinutes: number;
  /**
   * Time for one bid or move. When it runs out the move is made for the player
   * and the turn passes. There is no reserve and no limit on a stage: every
   * table plays all its rounds, so results of different tables are comparable.
   */
  readonly moveClockMs: number;
  /**
   * Move clocks a seat may let run out in a row before the autopilot plays it.
   * So a player who left costs the table two move clocks, not one for every move.
   */
  readonly timeoutsToAutopilot: number;
  /**
   * How long a deal is shown before its first turn opens: the first bidder's
   * move clock never runs while the tiles are still arriving on a screen.
   */
  readonly dealPauseMs: number;
  /** How long a finished round's result stays before the next deal. There is none after the last round. */
  readonly roundPauseMs: number;
  /**
   * How long a finished match's result stays on a player's screen, counting
   * down, before the client takes the player back to the cup's own page.
   */
  readonly matchResultMs: number;
  /**
   * Between a stage's draw and the start of its play, the heats included: the
   * tables are open and count down, and nobody holds a tile yet.
   */
  readonly gapMs: number;
  readonly checkInWindowMs: number;
  /** How long after the start the server may still begin the cup. */
  readonly startGraceMs: number;
  /**
   * How long the server may be unable to write before its tables say the cup
   * is paused. From then on a move clock that runs out hands no seat to the
   * autopilot.
   */
  readonly pauseAfterMs: number;
  /**
   * Longest outage a running cup survives: the time nobody could conduct it,
   * the server down or the database out of reach. Past it the cup is cancelled
   * and every fee goes back.
   */
  readonly recoveryLimitMs: number;
  /** Prize shares of the final table, 1st place first. */
  readonly prizeWeights: readonly number[];
  readonly schedule: WeeklyRule & { readonly timeZone: string };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export const CUP_CONFIG: CupConfig = deepFreeze({
  entryFee: 20_000,
  guarantee: 200_000,
  minField: 9,
  tableSize: 4,
  roundsByStage: { heats: 7, roundOf: 7, semifinals: 20, final: 40 },
  estimatedRoundMinutes: 3.3,
  moveClockMs: 30_000,
  timeoutsToAutopilot: 2,
  dealPauseMs: 3_000,
  roundPauseMs: 8_000,
  matchResultMs: 15_000,
  gapMs: 60_000,
  checkInWindowMs: 15 * 60_000,
  startGraceMs: 10 * 60_000,
  pauseAfterMs: 60_000,
  recoveryLimitMs: 10 * 60_000,
  prizeWeights: [50, 25, 15, 10],
  schedule: { weekday: 6, hour: 20, minute: 0, timeZone: "Europe/Riga" }
});
