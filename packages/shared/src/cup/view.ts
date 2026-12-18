/**
 * What the server tells a client about the current cup, built in one place so the
 * server cannot send something the client does not expect. Pure: rows in, view out.
 *
 * The view is public except `me`. It never carries the `MasterSeed`, only its
 * commitment: `Cup` has no seed to leak.
 */
import { actionsFor, visibleEntry, type CupActions, type Entry } from "./entry.js";
import type { Cup, CupState } from "./lifecycle.js";
import { prizePool } from "./payout.js";
import { deadlines } from "./schedule.js";

/** How many accounts hold a place, and how many of them have checked in. */
export interface FieldCounts {
  /**
   * Every account whose fee the cup holds: registered or checked in before the
   * start; from the start on, the field and those who did not check in.
   */
  readonly entries: number;
  /** Checked in; from the start on, the field that was drawn. */
  readonly checkedIn: number;
}

export interface CupSummary {
  readonly id: string;
  readonly game: "poker";
  readonly localStart: string;
  readonly timeZone: string;
  readonly startsAt: number;
  readonly checkInOpensAt: number;
  readonly state: CupState;
  readonly entryFee: number;
  readonly guarantee: number;
  readonly entries: number;
  readonly checkedIn: number;
  /** The pool if every account that holds a place now plays. */
  readonly prizePool: number;
  readonly seedCommitment: string | null;
}

/**
 * Where an account stands in a cup that has been drawn: the table it plays at
 * (with the cup's id, all a client needs to find it), the stage it went out
 * in, or its place in the final once the final is over.
 */
export type CupStanding =
  | { readonly kind: "playing"; readonly stage: number; readonly tableNo: number }
  | { readonly kind: "eliminated"; readonly stage: number }
  | { readonly kind: "finalist"; readonly place: number };

export interface CupAccountView {
  readonly entry: Entry | null;
  readonly balance: number;
  readonly actions: CupActions;
  /** Only once the account was drawn into the cup. */
  readonly standing?: CupStanding;
}

export interface CupView {
  /** The server's clock, so a client counts down from the same instant. */
  readonly now: number;
  readonly cup: CupSummary;
  /** Only for a signed-in account. */
  readonly me?: CupAccountView;
}

export function cupView(input: {
  readonly cup: Cup;
  readonly field: FieldCounts;
  readonly now: number;
  readonly account?: { readonly entry: Entry | undefined; readonly balance: number; readonly standing?: CupStanding | undefined };
}): CupView {
  const { cup, field, now, account } = input;
  const summary: CupSummary = {
    id: cup.id,
    game: cup.game,
    localStart: cup.localStart,
    timeZone: cup.timeZone,
    startsAt: cup.startsAt,
    checkInOpensAt: deadlines(cup.startsAt).checkInOpensAt,
    state: cup.state,
    entryFee: cup.entryFee,
    guarantee: cup.guarantee,
    entries: field.entries,
    checkedIn: field.checkedIn,
    prizePool: prizePool(field.entries, cup),
    seedCommitment: cup.seedCommitment
  };
  if (account === undefined) {
    return { now, cup: summary };
  }
  return {
    now,
    cup: summary,
    me: {
      entry: visibleEntry(account.entry),
      balance: account.balance,
      actions: actionsFor({ cup, entry: account.entry, balance: account.balance, now }),
      ...(account.standing !== undefined ? { standing: account.standing } : {})
    }
  };
}
