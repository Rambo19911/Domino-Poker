import type { cup } from "@domino-poker/shared";

/**
 * What the database keeps of a cup that is played, as the conductor needs it:
 * the transitions of a cup (its start, the end of a stage, its settlement),
 * what a table writes (a checkpoint, its result), and the stage as its tables
 * are opened.
 *
 * A transition is one transaction. It first moves the cup's revision on, and
 * only if the cup is still as the caller saw it; then it reads the rows the
 * decision is made from, so nothing can change under the decision; then it
 * writes what `decide` says, counts what it wrote, and commits only if the
 * counts fit (`cup.invariantProblem`). Run again, or by a second process, it
 * finds the revision moved on and writes nothing.
 *
 * The `MasterSeed` passes through here to the decisions and to the tables. It
 * is in no log line and in no error this store throws.
 */

/** A cup the conductor has work with, and how far its stage has come if it is running. */
export interface CupInPlay {
  readonly cup: cup.Cup;
  readonly stage: cup.StageProgress | undefined;
}

export interface StartFacts {
  readonly seed: cup.MasterSeed;
  /** Every entry that holds a place, read after the cup was closed to changes of entries. */
  readonly entries: readonly cup.StartEntry[];
}

export interface StageEndFacts {
  readonly seed: cup.MasterSeed;
  readonly stage: cup.StageRow;
  readonly next: cup.StageRow | undefined;
  readonly seats: readonly cup.SeatRow[];
}

/** One table of a stage, as the database holds what it is opened with. */
export interface TableToOpen {
  readonly table: cup.Table;
  readonly dealAttempt: number;
  /** Names frozen at the start, by user id: one for every person at the table. */
  readonly displayNames: Readonly<Record<string, string>>;
}

/** The stage a running cup is in: all its tables are opened with. */
export interface StageToOpen {
  readonly cupId: string;
  readonly masterSeed: cup.MasterSeed;
  readonly stage: cup.StageRow;
  /** The instant play starts at every table of the stage: one gap after its draw, and it never moves. */
  readonly startsAt: number;
  readonly tables: readonly TableToOpen[];
}

/**
 * The rows a transition wrote do not fit what the cup must be. The transaction
 * was rolled back; the cup must not go on until someone has looked.
 */
export class CupInvariantError extends Error {
  constructor(
    readonly cupId: string,
    readonly problem: string
  ) {
    super(`Cup ${cupId}: ${problem}.`);
    this.name = "CupInvariantError";
  }
}

export interface CupPlayStore {
  /**
   * Every cup the conductor has work with, earliest start first: in `check_in`
   * or `running`, or `finished` or `cancelled` and waiting for its settlement.
   */
  cupsInPlay(): Promise<readonly CupInPlay[]>;

  /**
   * T3. `undefined` if the cup was no longer in `check_in` at `rev`: it has been
   * started already, and nothing was written. Otherwise what `decide` said, written.
   */
  start(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly decide: (facts: StartFacts) => cup.StartDecision;
  }): Promise<cup.StartDecision | undefined>;

  /**
   * T5 and T6. `undefined` if the cup was no longer running stage `stage` at
   * `rev`, or a table of the stage is not complete. `at` is when the stage ended.
   */
  endStage(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly stage: number;
    readonly at: number;
    readonly decide: (facts: StageEndFacts) => cup.StageEndDecision;
  }): Promise<cup.StageEndDecision | undefined>;

  /**
   * T7 and T8, one step of them. `undefined` if the cup was no longer `finished`
   * or `cancelled` at `rev`: it is settled already, and nobody is asked.
   * Otherwise the cup's row is held, `decide` is asked with the entries and
   * every ledger row of the cup as they are at that instant, and what it said
   * is handed back. Only `paid` (with the prizes written on the finalists'
   * entries) and `refunded` are written, and with them the cup moves on a
   * revision; any other answer leaves every row as it was.
   */
  settle(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly decide: (facts: cup.SettlementFacts) => cup.Settlement;
  }): Promise<cup.Settlement | undefined>;

  /** The stage the cup is in, as its tables are opened; `undefined` unless the cup is running. */
  stageToOpen(cupId: string): Promise<StageToOpen | undefined>;

  /** A table has finished `rounds` rounds: its checkpoint and the round it is at, in one write. Safe to repeat. */
  saveCheckpoint(key: cup.TableKey, rounds: number, stateJson: string): Promise<void>;

  /** T4. A table's match is over: its seats' scores and places, and the table complete. A second call changes nothing. */
  saveResult(
    key: cup.TableKey,
    result: { readonly rounds: number; readonly seats: readonly cup.SeatScore[]; readonly at: number }
  ): Promise<void>;
}
