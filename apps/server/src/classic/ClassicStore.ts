import type { Seat } from "./room.js";

/**
 * Classic Domino's rows (migration 0020): where each fee is, and each match.
 * The ledger is the truth about coins; these rows are the rooms' book of it.
 * A fee is `open` while it is pending, held or banked: every later step moves
 * an open fee, whichever of the three it is in, so a write that failed earlier
 * can never leave a fee behind to be refunded after it was paid out.
 */

export const OPEN_HOLD_STATES = ["pending", "held", "banked"] as const;
export type OpenHoldState = (typeof OPEN_HOLD_STATES)[number];

/** One seat taking's fee in a paid room. */
export interface EntryFee {
  readonly entryId: string;
  readonly userId: string;
  readonly roomId: string;
  readonly seat: Seat;
  readonly fee: number;
}

export interface OpenHold extends EntryFee {
  readonly state: OpenHoldState;
}

/** A prize as decided when the match ended: `classic_payout` with this `ref`. */
export interface PlannedPayout {
  readonly ref: string;
  readonly userId: string;
  readonly amount: number;
}

export interface MatchBegin {
  readonly matchId: string;
  readonly roomId: string;
  readonly seed: string;
  readonly target: number;
  readonly fee: number;
  readonly pot: number;
  /** Every human's fee, banked now. */
  readonly entryIds: readonly string[];
}

export interface MatchSettlement {
  readonly matchId: string;
  /** The fees of those who sat to the end: paid out of the bank. */
  readonly paid: readonly string[];
  /** The fees of those who left: lost to the bank. */
  readonly forfeited: readonly string[];
  readonly payouts: readonly PlannedPayout[];
  readonly burned: number;
}

export interface MatchCancel {
  readonly matchId: string;
  readonly forfeited: readonly string[];
  readonly burned: number;
}

export interface ClassicStore {
  /** Written before the fee is taken; a second write of the same taking changes nothing. */
  holdPending(fee: EntryFee, now: number): Promise<void>;
  /** pending → held: the fee was taken. */
  holdTaken(entryId: string, now: number): Promise<void>;
  /** A pending row whose fee was not taken goes: nothing is held. */
  holdDropped(entryId: string): Promise<void>;
  /** open → refunded. */
  holdRefunded(entryId: string, now: number): Promise<void>;
  /** The match's row, and its humans' fees open → banked, in one transaction. */
  beginMatch(match: MatchBegin, now: number): Promise<void>;
  /** open → forfeited: the seat left the match. */
  holdForfeited(matchId: string, entryId: string, now: number): Promise<void>;
  /** The fees open → paid / forfeited, and the match ended with its prizes and burned coins, in one transaction. */
  settleMatch(settlement: MatchSettlement, now: number): Promise<void>;
  /** Every planned prize of the match is in the ledger. */
  payoutsDone(matchId: string): Promise<void>;
  /** The leavers' fees open → forfeited, and the match ended abnormally with its burned coins, in one transaction. */
  cancelMatch(cancel: MatchCancel, now: number): Promise<void>;

  // ---- for the reconcile loop ----

  openHolds(): Promise<readonly OpenHold[]>;
  /** Whether the ledger took this taking's fee. */
  debitTaken(userId: string, entryId: string): Promise<boolean>;
  /** Matches with no end yet, and their rooms. */
  unendedMatches(): Promise<readonly { readonly matchId: string; readonly roomId: string }[]>;
  /** Matches whose prizes were decided and are not all known to be paid. */
  unpaidMatches(): Promise<readonly { readonly matchId: string; readonly payouts: readonly PlannedPayout[] }[]>;
  /** A match cut short by a restart: ended abnormally; what its leavers forfeited burns. */
  abandonMatch(matchId: string, now: number): Promise<void>;

  close(): Promise<void>;
}
