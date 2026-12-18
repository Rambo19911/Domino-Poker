/**
 * Weekly Cup: the one place where its numbers live.
 *
 * The rules page, the server and the client all read this object, so the text a
 * player sees cannot differ from what the server does. Durations are milliseconds.
 */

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
  readonly roundsPerMatch: number;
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
  /** Between the last table ending and the next stage's draw. */
  readonly gapMs: number;
  readonly checkInWindowMs: number;
  /** How long after the start the server may still begin the cup. */
  readonly startGraceMs: number;
  /** Longest outage a running cup survives. */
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
  roundsPerMatch: 3,
  moveClockMs: 30_000,
  timeoutsToAutopilot: 2,
  gapMs: 60_000,
  checkInWindowMs: 15 * 60_000,
  startGraceMs: 10 * 60_000,
  recoveryLimitMs: 10 * 60_000,
  prizeWeights: [50, 25, 15, 10],
  schedule: { weekday: 6, hour: 20, minute: 0, timeZone: "Europe/Riga" }
});
