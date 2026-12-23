/**
 * What the server tells a client about the Weekly Cup, built in one place so the
 * server cannot send something the client does not expect. Pure: rows in, view out.
 *
 * Two cups are told: the current one, and beside it the one that was settled
 * last, so last week's result is there all week. The view is public except `me`.
 * Every amount in it is worked out here; a client shows them and adds nothing.
 *
 * The `MasterSeed` is told of a cup that is over and of no other: `Cup` has no
 * seed to leak, and only an `OverCup` can carry one into this file.
 */
import type { PublicKey } from "../avatarCatalog.js";
import { mayDonate, type DonatePermission, type DonationAmount, type TopPatrons } from "./donation.js";
import { actionsFor, FEE_HELD_STATES, visibleEntry, type CupActions, type Entry, type EntryPayment } from "./entry.js";
import type { Cup, CupCancelReason, CupState } from "./lifecycle.js";
import { prizePool, prizes, type PaidIn } from "./payout.js";
import { deadlines } from "./schedule.js";

/** How many accounts hold a place, how many of them have checked in, and what was donated: the fund is made of these. */
export interface FieldCounts extends PaidIn {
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
  /** The fund if every account that holds a place now plays, its donations included. */
  readonly prizePool: number;
  /** What the four places of the final get from that pool, champion first: the split the payout makes. */
  readonly prizes: readonly number[];
  /** What was donated in all, as it was given: `intoFund` of it is in the pool. Absent when nothing was. */
  readonly donated?: number;
  /** Who gave it: the first `TOP_PATRONS`, and how many there are. Absent when nobody did. */
  readonly patrons?: TopPatrons;
  readonly seedCommitment: string | null;
  /** Why the cup was cancelled; `null` unless it was. */
  readonly cancelReason: CupCancelReason | null;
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

/** What the rows of one cup say of one account: its entry, the ledger's word on its fee, and where it came. */
export interface AccountInCup {
  readonly entry: Entry | undefined;
  readonly payment: EntryPayment | undefined;
  /** Where the account stands in the cup, once it was drawn into it. */
  readonly standing: CupStanding | undefined;
  /** The prize written on a finalist's entry when the cup was paid. */
  readonly prize: number | undefined;
}

/** One place of a final that was paid: who holds it, the name frozen at the cup's start, and the prize the ledger holds. */
export interface CupPlace {
  readonly place: number;
  readonly publicKey: PublicKey;
  readonly name: string;
  readonly prize: number;
}

/** A place of that final whose person has deleted the account: the place and its prize stay. */
export interface GonePlace {
  readonly gone: true;
  readonly place: number;
  /** `GONE_NAME`. */
  readonly name: string;
  readonly prize: number;
}

interface OverCupRow {
  readonly id: string;
  readonly localStart: string;
  readonly timeZone: string;
  readonly startsAt: number;
  readonly entryFee: number;
  readonly guarantee: number;
  readonly field: FieldCounts;
}

/**
 * A cup that is over, as the database holds it: paid with its final's four
 * places, or refunded with the reason it was cancelled for. It carries the
 * `MasterSeed` in hex, which from here on anyone may see. A cup that was
 * cancelled before its check-in opened never had one.
 */
export type OverCup = OverCupRow &
  (
    | { readonly state: "paid"; readonly seedCommitment: string; readonly seed: string; readonly places: readonly (CupPlace | GonePlace)[] }
    | { readonly state: "refunded"; readonly seedCommitment: string | null; readonly seed: string | null; readonly cancelReason: CupCancelReason }
  );

/** The outcome of a cup that is over, as everyone is told it. SHA-256 of the bytes of `seed` is `seedCommitment`. */
export type SettledCup = Pick<OverCupRow, "id" | "localStart" | "timeZone" | "startsAt"> & {
  /** Who checked in: the field that was drawn, or the one that was too small to be. */
  readonly fieldSize: number;
} & (
    | {
        readonly state: "paid";
        readonly prizePool: number;
        /** The final, champion first. */
        readonly places: readonly (CupPlace | GonePlace)[];
        readonly seedCommitment: string;
        readonly seed: string;
      }
    | { readonly state: "refunded"; readonly cancelReason: CupCancelReason; readonly seedCommitment: string | null; readonly seed: string | null }
  );

/** What a cup that is over meant to an account that held a place in it. */
export type SettledEntry =
  | { readonly kind: "finalist"; readonly place: number; readonly prize: number }
  /** Out in `stage`, counted from 0. */
  | { readonly kind: "eliminated"; readonly stage: number }
  /** It did not check in: its fee stayed in the prize pool. */
  | { readonly kind: "no_show" }
  /** The cup was cancelled, and the fee came back. */
  | { readonly kind: "refunded"; readonly amount: number };

export interface CupAccountView {
  readonly entry: Entry | null;
  readonly balance: number;
  /** `donate`: absent from a server of a release before. */
  readonly actions: CupActions & { readonly donate?: DonatePermission };
  /** Only once the account was drawn into the cup. */
  readonly standing?: CupStanding;
  /** What the account itself gave to the cup; absent when nothing. */
  readonly donated?: number;
  /** Only if the account held a place in the cup that was settled last. */
  readonly last?: SettledEntry;
}

export interface CupView {
  /** The server's clock, so a client counts down from the same instant. */
  readonly now: number;
  /** The current cup: the earliest one that is not over. */
  readonly cup: CupSummary;
  /** The cup that was settled last; absent until one is over. */
  readonly last?: SettledCup;
  /** Only for a signed-in account. */
  readonly me?: CupAccountView;
}

export function cupView(input: {
  readonly cup: Cup;
  readonly field: FieldCounts;
  readonly patrons?: TopPatrons | undefined;
  readonly now: number;
  readonly last?: OverCup | undefined;
  readonly account?: {
    readonly entry: Entry | undefined;
    readonly balance: number;
    readonly standing?: CupStanding | undefined;
    /** What the account's donations in the cup's fund come to. */
    readonly donated?: DonationAmount | undefined;
    /** What the rows of the last cup say of the account. */
    readonly last?: AccountInCup | undefined;
  };
}): CupView {
  const { cup, field, patrons, now, last, account } = input;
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
    prizePool: prizePool(field, cup),
    prizes: prizes(field, cup),
    ...(field.donated !== undefined ? { donated: field.donated } : {}),
    ...(patrons !== undefined ? { patrons } : {}),
    seedCommitment: cup.seedCommitment,
    cancelReason: cup.cancelReason
  };
  const told = { now, cup: summary, ...(last !== undefined ? { last: settledCup(last) } : {}) };
  if (account === undefined) {
    return told;
  }
  const mine = last !== undefined && account.last !== undefined ? settledEntry(last.state, account.last) : undefined;
  return {
    ...told,
    me: {
      entry: visibleEntry(account.entry),
      balance: account.balance,
      actions: { ...actionsFor({ cup, entry: account.entry, balance: account.balance, now }), donate: mayDonate({ cup, now, balance: account.balance }) },
      ...(account.standing !== undefined ? { standing: account.standing } : {}),
      ...(account.donated !== undefined ? { donated: account.donated } : {}),
      ...(mine !== undefined ? { last: mine } : {})
    }
  };
}

function settledCup(over: OverCup): SettledCup {
  const { id, localStart, timeZone, startsAt, seedCommitment, seed } = over;
  const common = { id, localStart, timeZone, startsAt, fieldSize: over.field.checkedIn };
  if (over.state === "paid") {
    return { ...common, state: "paid", prizePool: prizePool(over.field, over), places: over.places, seedCommitment: over.seedCommitment, seed: over.seed };
  }
  return { ...common, state: "refunded", cancelReason: over.cancelReason, seedCommitment, seed };
}

function settledEntry(state: OverCup["state"], account: AccountInCup): SettledEntry | undefined {
  const { entry, payment, standing, prize } = account;
  if (state === "refunded") {
    const held = entry !== undefined && FEE_HELD_STATES.includes(entry.state);
    return held && payment?.refunded === true ? { kind: "refunded", amount: payment.amount } : undefined;
  }
  if (standing?.kind === "finalist") {
    return prize === undefined ? undefined : { kind: "finalist", place: standing.place, prize };
  }
  if (standing?.kind === "eliminated") {
    return { kind: "eliminated", stage: standing.stage };
  }
  return entry?.state === "no_show" ? { kind: "no_show" } : undefined;
}
