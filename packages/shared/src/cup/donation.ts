/**
 * A donation to a cup: coins an account gives to its prize money. Half of them
 * go into the fund (`prizePool`), the other half are gone. A cup that is not
 * played returns all of them.
 *
 * Pure: facts in, decisions out. The coin ledger cannot be written together with
 * the cup's rows, so a donation is made of steps, as a registration is:
 *
 *   pending --(its coins are taken)--> confirmed: it is in the fund
 *      \                                  \--(the cup is cancelled)--> refunded
 *       \--(the cup closed before it got into the fund)--> refunded
 *
 * Two rules keep the coins whole wherever a server stops:
 *
 * 1. A donation gets into the fund only while the cup is open. The cup never
 *    opens again, so one that is `pending` in a closed cup can only come back.
 * 2. `refunded` is written only once the ledger says the coins are back.
 */
import { CLOSED_FOR_ENTRIES, OPEN_FOR_ENTRIES } from "./entry.js";
import { doors, type Cup, type CupState } from "./lifecycle.js";

declare const donationAmountBrand: unique symbol;

/** Whole coins, more than none, and an even number: half of it is whole too. Made by `donationAmount` alone. */
export type DonationAmount = number & { readonly [donationAmountBrand]: true };

export function donationAmount(value: number): DonationAmount {
  if (!Number.isSafeInteger(value) || value <= 0 || value % 2 !== 0) {
    throw new Error(`${value} is not the amount of a donation.`);
  }
  return value as DonationAmount;
}

/** The amounts a player may choose from. The server takes no other. */
export const DONATION_CHOICES: readonly DonationAmount[] = [50_000, 250_000, 1_000_000].map(donationAmount);

/** What several donations are together; `undefined` for none. */
export function donatedInAll(amounts: readonly DonationAmount[]): DonationAmount | undefined {
  return amounts.length === 0 ? undefined : donationAmount(amounts.reduce((total, amount) => total + amount, 0));
}

export const DONATION_STATES = ["pending", "confirmed", "refunded"] as const;
export type DonationState = (typeof DONATION_STATES)[number];

export interface Donation {
  readonly cupId: string;
  readonly amount: DonationAmount;
  readonly state: DonationState;
}

/** The ledger's word on the coins of one donation. */
export interface DonationPayment {
  readonly amount: number;
  readonly returned: boolean;
}

/** One change of a donation's state, legal only while the cup is in one of `cupStates`. */
export interface DonationMove {
  readonly from: DonationState;
  readonly to: DonationState;
  readonly cupStates: readonly CupState[];
}

/**
 * Why a donation is not taken: its id belongs to a donation of another amount or
 * to another cup; the cup is not the current one; the cup has started or is
 * cancelled, and the account has its coins; or it has too few of them.
 */
export type DonationRefusal = "mismatch" | "not_current" | "closed" | "insufficient_coins";

export type DonationDecision =
  /** It is in the fund. */
  | { readonly kind: "done" }
  | { readonly kind: "refuse"; readonly reason: DonationRefusal }
  /** Its row is written, and then its coins are taken. */
  | { readonly kind: "pay"; readonly cupStates: readonly CupState[] };

/** `donation` is what the account gave under this id before, with nothing of it left half done. */
export function decideDonation(input: {
  /** The current cup. */
  readonly cup: Cup;
  readonly now: number;
  readonly balance: number;
  readonly wanted: { readonly cupId: string; readonly amount: DonationAmount };
  readonly donation: Donation | undefined;
}): DonationDecision {
  const { cup, now, balance, wanted, donation } = input;
  const refuse = (reason: DonationRefusal): DonationDecision => ({ kind: "refuse", reason });
  if (donation !== undefined && (donation.cupId !== wanted.cupId || donation.amount !== wanted.amount)) {
    return refuse("mismatch");
  }
  if (donation?.state === "confirmed") {
    return { kind: "done" };
  }
  if (donation?.state === "refunded") {
    return refuse("closed");
  }
  if (cup.id !== wanted.cupId) {
    return refuse("not_current");
  }
  if (doors(cup, now) === "closed") {
    return refuse("closed");
  }
  return balance < wanted.amount ? refuse("insufficient_coins") : { kind: "pay", cupStates: OPEN_FOR_ENTRIES };
}

export type DonationRepair =
  | ({ readonly kind: "move" } & DonationMove)
  | { readonly kind: "refund"; readonly amount: number }
  | { readonly kind: "none" };

/** States of a cup that is not played to its end: it keeps no donation. */
const NOT_PLAYED: readonly CupState[] = ["cancelled", "refunded"];

/**
 * What is left to do for a donation whose coins were taken: into the fund while
 * the cup is open, back to the account when it cannot get there or the cup is
 * cancelled, and marked once they are back. The cup's state must have been read
 * at the same instant as the donation or before it.
 */
export function donationRepair(input: { readonly cupState: CupState; readonly state: DonationState; readonly payment: DonationPayment | undefined }): DonationRepair {
  const { cupState, state, payment } = input;
  if (payment === undefined || state === "refunded") {
    return { kind: "none" };
  }
  if (payment.returned) {
    return { kind: "move", from: state, to: "refunded", cupStates: CLOSED_FOR_ENTRIES };
  }
  if (NOT_PLAYED.includes(cupState) || (state === "pending" && !OPEN_FOR_ENTRIES.includes(cupState))) {
    return { kind: "refund", amount: payment.amount };
  }
  return state === "pending" ? { kind: "move", from: "pending", to: "confirmed", cupStates: OPEN_FOR_ENTRIES } : { kind: "none" };
}
