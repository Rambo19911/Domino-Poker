import type { Rules } from "@domino-poker/core/classic";

import type { TableCommand } from "./classicTable.js";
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
  /** The game of the match: whose statistics it counts for. */
  readonly rules: Rules;
  readonly seed: string;
  readonly target: number;
  readonly fee: number;
  readonly pot: number;
  /** Every human's fee, banked now. */
  readonly entryIds: readonly string[];
}

/** How a person's seat ended its match (02, `classic_results`): sat to the end, pressed "Leave" (J9), or away at the end (J15). */
export type SeatOutcome = "finished" | "left" | "absent";

interface SeatPlace {
  readonly seat: Seat;
  /** 1..4 (R12). A leaver's seat has the place its bot reached. */
  readonly place: number;
  /** The seat's total at the end. */
  readonly points: number;
  readonly roundsWon: number;
}

/** One seat of a finished match. Only a registered human has an account and a prize; a bot sat to the end. */
export type SeatResult =
  | (SeatPlace & { readonly player: "bot" })
  | (SeatPlace & { readonly player: "guest"; readonly outcome: SeatOutcome })
  | (SeatPlace & { readonly player: "human"; readonly userId: string; readonly outcome: SeatOutcome; readonly payout: number });

/** A match that ended at its table, as its results are kept (02, "Datubāze"; decisions 6 and 7). */
export interface MatchRecord {
  /** Every command the table applied: with the match's row, `replayMatch({ rules, seed, target }, moves)` is the match (07, "Strīdi"). */
  readonly moves: readonly TableCommand[];
  /** In seat order. */
  readonly seats: readonly SeatResult[];
  /** Decision 6, J21: four registered accounts sat down, so the match counts for the leaderboard. */
  readonly rated: boolean;
}

/**
 * What one finished match adds to an account's Classic statistics (decision 7)
 * and leaderboard (decision 6, J21). `places[n]` is 1 for the (n+1)-th place
 * reached; a leaver's game is a game left and has no place (02: it is a loss).
 */
export interface StatsDelta {
  readonly userId: string;
  readonly places: readonly [number, number, number, number];
  readonly left: number;
  readonly points: number;
  readonly roundsWon: number;
  readonly ratedGames: number;
  readonly ratedWins: number;
  /** When the rated win was, for the leaderboard's tie-break; `null` without one. */
  readonly ratedWinAt: number | null;
}

export interface MatchSettlement {
  readonly matchId: string;
  /** The fees of those who sat to the end: paid out of the bank. */
  readonly paid: readonly string[];
  /** The fees of those who left: lost to the bank. */
  readonly forfeited: readonly string[];
  readonly payouts: readonly PlannedPayout[];
  readonly burned: number;
  /** The match's results, written with its end: in the same transaction, once. None when its table is not here. */
  readonly record?: MatchRecord;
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
  /**
   * The fees open → paid / forfeited, and the match ended normally with its prizes and burned coins, in one
   * transaction; with its record, also its moves, its results and its players' statistics in the match's game. Once: a second call changes nothing.
   */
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
