import type { cup } from "@domino-poker/shared";

/**
 * What the Weekly Cup keeps in the database, as far as registration needs it.
 * Every method is one statement or one short transaction. The service above
 * decides; this only writes what it is told, and says whether the row was still
 * as the decision saw it.
 *
 * The `MasterSeed` goes in through `openCheckIn`, and one method reads it back:
 * `lastSettled`, of a cup that is over, when anyone may see it.
 */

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

/** One donation. The id is the giver's own. */
export interface DonationKey {
  readonly userId: string;
  readonly donationId: string;
}

/** A donation, the state of its cup and the ledger's word on its coins, read at one instant. */
export interface DonationFacts {
  readonly donation: cup.Donation;
  readonly cupState: cup.CupState;
  readonly payment: cup.DonationPayment | undefined;
}

export interface CupStore {
  /** T1. Creates the cup unless a cup with this id exists. Safe to repeat and to race. */
  createCup(cup: cup.Cup): Promise<void>;

  getCup(cupId: string): Promise<cup.Cup | undefined>;

  /** Every cup of the week of `cupId` and of the weeks after it, by week: ids order as their weeks do. T1 is decided from them. */
  cupsFrom(cupId: string): Promise<readonly cup.Cup[]>;

  /** The earliest cup that is not over (neither `paid` nor `refunded`). */
  currentCup(): Promise<cup.Cup | undefined>;

  /**
   * The cup that was settled last: of the cups that are over (`paid` or
   * `refunded`), the one with the latest start. With its seed.
   */
  lastSettled(): Promise<cup.OverCup | undefined>;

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

  /** One account's entry in a cup, what the ledger says about the fee of its current attempt, and where it came. */
  account(key: EntryKey): Promise<cup.AccountInCup>;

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

  donation(key: DonationKey): Promise<DonationFacts | undefined>;

  /**
   * Writes the donation as `pending`, for its coins to be taken, with the name
   * the account has now. `done` also when it is there already, `pending` and the same.
   */
  openDonation(
    input: DonationKey & { readonly cupId: string; readonly amount: cup.DonationAmount; readonly at: number; readonly cupStates: readonly cup.CupState[] }
  ): Promise<WriteResult>;

  /** What each of the accounts gave to the cup's fund; one that gave nothing is not in the map. `field` says whether anyone did. */
  donatedBy(cupId: string, userIds: readonly string[]): Promise<ReadonlyMap<string, cup.DonationAmount>>;

  /** Who gave to the cup's fund: the first `limit`, all of them without it; `undefined` when nobody did. `field` says whether anyone did. */
  patrons(cupId: string, limit?: number): Promise<cup.TopPatrons | undefined>;

  /** Moves the donation from one state to another, while the cup is in one of `cupStates`. */
  moveDonation(input: DonationKey & { readonly cupId: string } & cup.DonationMove): Promise<WriteResult>;

  /**
   * Donations left half done: their coins were taken, and they are `pending`, or
   * still in the fund of a cup that is cancelled.
   */
  unsettledDonations(): Promise<readonly (DonationKey & { readonly cupId: string })[]>;

  /** The account's entries in the cups that are not over, each with its cup's state: whether its name is frozen is decided from them. */
  entriesNotOver(userId: string): Promise<readonly { readonly cupState: cup.CupState; readonly entryState: cup.EntryState }[]>;
}
