import type { cup } from "@domino-poker/shared";

/**
 * What the Weekly Cup keeps in the database, as far as registration needs it.
 * Every method is one statement or one short transaction. The service above
 * decides; this only writes what it is told, and says whether the row was still
 * as the decision saw it.
 *
 * Nothing here returns the `MasterSeed`: it goes in through `openCheckIn` and no
 * method reads it back.
 */

/** One account's entry in a cup, and what the ledger says about the fee of its current attempt. */
export interface CupAccount {
  readonly entry: cup.Entry | undefined;
  readonly payment: cup.EntryPayment | undefined;
  /** Where the account stands in the cup, once it was drawn into it. */
  readonly standing: cup.CupStanding | undefined;
}

/**
 * How a guarded write ended.
 * - `done`: the row is now as asked.
 * - `cup_state`: the cup is no longer in a state that allows it.
 * - `entry_changed`: the entry was not as the decision saw it; someone else moved it.
 */
export type WriteResult = "done" | "cup_state" | "entry_changed";

export interface EntryKey {
  readonly cupId: string;
  readonly userId: string;
}

export interface CupStore {
  /** T1. Creates the cup unless a cup with this id exists. Safe to repeat and to race. */
  createCup(cup: cup.Cup): Promise<void>;

  getCup(cupId: string): Promise<cup.Cup | undefined>;

  /** The earliest cup that is not over (neither `paid` nor `refunded`). */
  currentCup(): Promise<cup.Cup | undefined>;

  /** Every cup still in `registration`: the ones check-in may be due for. */
  cupsInRegistration(): Promise<readonly cup.Cup[]>;

  /**
   * T2. Moves the cup from `registration` at revision `rev` to `check_in`, and
   * stores the seed and its commitment in the same statement. `false` if the cup
   * was no longer there: someone else opened it, with their seed.
   */
  openCheckIn(input: {
    readonly cupId: string;
    readonly rev: number;
    readonly seed: string;
    readonly seedCommitment: string;
  }): Promise<boolean>;

  account(key: EntryKey): Promise<CupAccount>;

  /**
   * Opens `attempt` for a fee to be taken: a new `pending` row for attempt 1, or
   * the withdrawn row of the attempt before moved on. `done` also when the row
   * already is `pending` at this attempt.
   */
  openAttempt(input: EntryKey & { readonly attempt: number; readonly cupStates: readonly cup.CupState[] }): Promise<WriteResult>;

  /** Moves the entry between two states of one attempt, while the cup is in one of `cupStates`. */
  moveEntry(input: EntryKey & cup.EntryMove): Promise<WriteResult>;

  field(cupId: string): Promise<cup.FieldCounts>;

  /**
   * Entries a command left half done: the fee of the current attempt was taken and
   * not returned, but the entry is `pending` or `withdrawn`.
   */
  unsettled(): Promise<readonly EntryKey[]>;
}
