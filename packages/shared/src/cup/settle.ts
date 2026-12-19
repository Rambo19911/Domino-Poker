/**
 * Settlement: the money step that ends a cup. A finished cup pays its four
 * finalists (T7); a cancelled cup returns every fee it holds (T8).
 *
 * The coin ledger cannot be written together with the cup's rows, so a
 * settlement is made of steps, and this is the one place that says which step
 * is next. It is asked with what the ledger and the entries say right now and
 * answers with the ledger rows still to be written, or that the cup may move
 * on, or that it must not. Every ledger row is applied once by its key, so the
 * same answer acted on twice, by two processes, or again after a crash, leaves
 * the same rows; and the cup moves on only on an answer made from rows read
 * after the last of them was written.
 */
import { FEE_HELD_STATES, type EntryState } from "./entry.js";
import { prizePool, prizes, type PoolTerms } from "./payout.js";

/** One row of the coin ledger that belongs to the cup, with its sign as the ledger keeps it. */
export type CupLedgerRow =
  | { readonly reason: "cup_entry" | "cup_refund"; readonly userId: string; readonly attempt: number; readonly delta: number }
  | { readonly reason: "cup_prize"; readonly userId: string; readonly delta: number };

/** An entry as a settlement reads it. */
export interface SettlementEntry {
  readonly userId: string;
  readonly attempt: number;
  readonly state: EntryState;
  readonly finalPlace: number | null;
}

export interface SettlementFacts {
  /** The cup's own fee and guarantee, and which of the two settlements it waits for. */
  readonly cup: PoolTerms & { readonly state: "finished" | "cancelled" };
  readonly entries: readonly SettlementEntry[];
  /** Every ledger row of the cup, read at one instant. */
  readonly ledger: readonly CupLedgerRow[];
}

/** A fee the cup holds: taken for one attempt and not returned. */
export interface HeldFee {
  readonly userId: string;
  readonly attempt: number;
  readonly amount: number;
}

/** What one finalist is paid. */
export interface Prize {
  readonly userId: string;
  readonly place: number;
  readonly amount: number;
}

export type Settlement =
  /** Prizes the ledger does not hold yet. */
  | { readonly kind: "pay"; readonly prizes: readonly Prize[] }
  /** Fees a cancelled cup still holds. */
  | { readonly kind: "refund"; readonly fees: readonly HeldFee[] }
  /** Every prize is in the ledger and the sums fit: the cup is paid. */
  | { readonly kind: "paid"; readonly pool: number; readonly prizes: readonly Prize[] }
  /** Nothing is held any more: the cup is refunded. */
  | { readonly kind: "refunded" }
  /** Registrations that stopped half way hold these fees without a place; registration returns them, and then the cup is paid. */
  | { readonly kind: "wait"; readonly fees: readonly HeldFee[] }
  /** The numbers do not fit. Nothing more is written, and the cup stays as it is until someone has looked. */
  | { readonly kind: "stop"; readonly problem: string };

const stop = (problem: string): Settlement => ({ kind: "stop", problem });
const sum = (numbers: readonly number[]): number => numbers.reduce((total, value) => total + value, 0);

/** Every fee in the ledger rows that was taken for an attempt and not returned for that attempt. */
export function heldFees(ledger: readonly CupLedgerRow[]): HeldFee[] {
  const fees = ledger.filter((row) => row.reason !== "cup_prize");
  return fees
    .filter((row) => row.reason === "cup_entry" && !fees.some((other) => other.reason === "cup_refund" && other.userId === row.userId && other.attempt === row.attempt))
    .map((row) => ({ userId: row.userId, attempt: row.attempt, amount: -row.delta }));
}

export function decideSettlement(facts: SettlementFacts): Settlement {
  const { cup, entries, ledger } = facts;
  const fees = ledger.filter((row) => row.reason !== "cup_prize");
  const paidOut = ledger.filter((row) => row.reason === "cup_prize");
  const held = heldFees(ledger);
  /** What the cup holds of fees: taken, less returned. */
  const holding = -sum(fees.map((row) => row.delta));

  if (cup.state === "cancelled") {
    if (paidOut.length > 0) {
      return stop(`the ledger holds ${paidOut.length} ${paidOut.length === 1 ? "prize" : "prizes"} of the cancelled cup`);
    }
    if (held.length > 0) {
      return { kind: "refund", fees: held };
    }
    return holding === 0 ? { kind: "refunded" } : stop(`fees and refunds of the cancelled cup add up to ${-holding}, not to 0`);
  }

  const paid = entries.filter((entry) => FEE_HELD_STATES.includes(entry.state)).length;
  const pool = prizePool(paid, cup);
  const amounts = prizes(paid, cup);
  // Only a finalist's entry can hold a place: the entries' table refuses any other.
  const places = entries
    .flatMap((entry) => (entry.finalPlace !== null ? [{ userId: entry.userId, place: entry.finalPlace }] : []))
    .sort((a, b) => a.place - b.place);
  const expected = amounts.map((_amount, index) => index + 1);
  if (places.map((finalist) => finalist.place).join() !== expected.join()) {
    return stop(`the finalists hold the places ${places.map((finalist) => finalist.place).join()}, not ${expected.join()}`);
  }
  // A fee held by an attempt that holds no place is registration's to return; until it has, the sums below cannot fit.
  const unsettled = held.filter((fee) => entries.some((entry) => entry.userId === fee.userId && entry.attempt === fee.attempt && !FEE_HELD_STATES.includes(entry.state)));
  if (unsettled.length > 0) {
    return { kind: "wait", fees: unsettled };
  }
  // Nothing is paid from a pool whose fees the ledger does not confirm.
  if (holding !== cup.entryFee * paid) {
    return stop(`the cup holds ${holding} in fees, and ${paid} entries at ${cup.entryFee} are ${cup.entryFee * paid}`);
  }
  const decided: Prize[] = places.map((finalist, index) => ({ ...finalist, amount: amounts[index]! }));
  const inLedger = decided.filter((prize) => paidOut.some((row) => row.userId === prize.userId && row.delta === prize.amount));
  // Every prize row of the cup must be one of the four decided here: then their sum is the pool.
  if (paidOut.length > inLedger.length) {
    const rows = `${paidOut.length} ${paidOut.length === 1 ? "row" : "rows"}`;
    return stop(`the ledger holds prizes of ${sum(paidOut.map((row) => row.delta))} for the cup, in ${rows}; the pool of ${pool} is split ${amounts.join(", ")}`);
  }
  const missing = decided.filter((prize) => !inLedger.includes(prize));
  return missing.length > 0 ? { kind: "pay", prizes: missing } : { kind: "paid", pool, prizes: decided };
}
