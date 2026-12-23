/**
 * One account's `Entry` in one cup: what the account may do now, and why not.
 *
 * Every function here is a rule the client shows and the server enforces, so
 * both read it from this file. A decision never writes: it says what to write.
 *
 *   (none) -> pending -> registered -> checked_in
 *                           |
 *                           v
 *                       withdrawn -> pending (the next attempt)
 *
 * `pending` is an attempt whose fee is being taken. It is not an entry yet: it
 * holds no place, and the fee can only ever belong to an attempt that has a row.
 */
import type { CupErrorCode } from "../errors.js";

import { CUP_STATES, checkInOpen, doors, type Cup, type CupState } from "./lifecycle.js";

export const ENTRY_STATES = [
  "pending",
  "registered",
  "withdrawn",
  "checked_in",
  "no_show",
  "playing",
  "eliminated",
  "finalist"
] as const;
export type EntryState = (typeof ENTRY_STATES)[number];

export interface Entry {
  /** 1, 2, ...: a registration after a withdrawal is a new attempt with its own fee. */
  readonly attempt: number;
  readonly state: EntryState;
}

/** The ledger's word on the fee of one attempt. */
export interface EntryPayment {
  /** When the fee was taken. */
  readonly at: number;
  readonly amount: number;
  readonly refunded: boolean;
}

/** One change of an entry's state, legal only while the cup row is in `cupStates`. */
export interface EntryMove {
  readonly attempt: number;
  readonly from: EntryState;
  readonly to: EntryState;
  readonly cupStates: readonly CupState[];
}

interface Refusal {
  readonly kind: "refuse";
  readonly reason: CupErrorCode;
}

/** Nothing to write: what was asked for is already so. */
interface Noop<Reason extends CupErrorCode> {
  readonly kind: "noop";
  readonly reason: Reason;
}

export type RegisterDecision =
  | Refusal
  | Noop<"CUP_ALREADY_REGISTERED">
  | {
      readonly kind: "pay";
      readonly attempt: number;
      readonly fee: number;
      readonly cupStates: readonly CupState[];
    };

export type WithdrawDecision = Refusal | Noop<"CUP_NOT_REGISTERED"> | ({ readonly kind: "move" } & EntryMove);

export type CheckInDecision = Refusal | Noop<"CUP_ALREADY_CHECKED_IN"> | ({ readonly kind: "move" } & EntryMove);

export type EntryRepair =
  | ({ readonly kind: "move" } & EntryMove)
  | { readonly kind: "refund"; readonly attempt: number; readonly amount: number }
  | { readonly kind: "none" };

export type Permission = { readonly allowed: true } | { readonly allowed: false; readonly reason: CupErrorCode };

export interface CupActions {
  readonly register: Permission;
  readonly withdraw: Permission;
  readonly checkIn: Permission;
}

/**
 * States of an entry whose fee the cup holds, before the start and after it:
 * every state but an attempt that was only opened and one that was withdrawn.
 * These are the entries a prize pool is built from.
 */
export const FEE_HELD_STATES: readonly EntryState[] = ENTRY_STATES.filter((state) => state !== "pending" && state !== "withdrawn");

/** Cup states in which entries still come and go. From the start on they are fixed. */
export const OPEN_FOR_ENTRIES: readonly CupState[] = ["registration", "check_in"];
export const CLOSED_FOR_ENTRIES: readonly CupState[] = CUP_STATES.filter((state) => !OPEN_FOR_ENTRIES.includes(state));

const refuse = (reason: CupErrorCode): Refusal => ({ kind: "refuse", reason });

/** Whether the account holds a place in the cup, and so a fee. */
export function isIn(entry: Entry | undefined): boolean {
  return entry?.state === "registered" || entry?.state === "checked_in";
}

/**
 * Whether the account's name may not change now (decision 29). The cup shows
 * the name frozen at the draw while the account plays on, so a new name would
 * leave the old one free for another account to take and show beside it. Out
 * of the cup, or once it is over, the name is the account's to change.
 */
export function nameFrozen(cupState: CupState, entryState: EntryState): boolean {
  return cupState === "running" && (entryState === "playing" || entryState === "finalist");
}

/** The entry as its owner sees it: an attempt that was only opened is no entry. */
export function visibleEntry(entry: Entry | undefined): Entry | null {
  return entry === undefined || entry.state === "pending" ? null : { state: entry.state, attempt: entry.attempt };
}

/**
 * Registration is open until the start. The fee is the cup's own, taken at once.
 * A withdrawn account registers again as a new attempt.
 */
export function decideRegister(input: {
  readonly cup: Cup;
  readonly entry: Entry | undefined;
  readonly balance: number;
  readonly now: number;
}): RegisterDecision {
  const { cup, entry, balance, now } = input;
  if (doors(cup, now) === "closed") {
    return refuse("CUP_REGISTRATION_CLOSED");
  }
  if (isIn(entry)) {
    return { kind: "noop", reason: "CUP_ALREADY_REGISTERED" };
  }
  const attempt = nextAttempt(entry);
  if (attempt === undefined) {
    return refuse("CUP_REGISTRATION_CLOSED");
  }
  if (balance < cup.entryFee) {
    return refuse("CUP_INSUFFICIENT_COINS");
  }
  return { kind: "pay", attempt, fee: cup.entryFee, cupStates: OPEN_FOR_ENTRIES };
}

/** Full refund, but only until check-in opens: after that the way out is not to check in. */
export function decideWithdraw(input: {
  readonly cup: Cup;
  readonly entry: Entry | undefined;
  readonly now: number;
}): WithdrawDecision {
  const { cup, entry, now } = input;
  if (entry === undefined || entry.state === "pending") {
    return refuse("CUP_NOT_REGISTERED");
  }
  if (entry.state === "withdrawn") {
    return { kind: "noop", reason: "CUP_NOT_REGISTERED" };
  }
  if (entry.state !== "registered" || doors(cup, now) !== "registration") {
    return refuse("CUP_WITHDRAW_CLOSED");
  }
  return { kind: "move", attempt: entry.attempt, from: "registered", to: "withdrawn", cupStates: ["registration"] };
}

/** One tap, inside the window between check-in opening and the start. */
export function decideCheckIn(input: {
  readonly cup: Cup;
  readonly entry: Entry | undefined;
  readonly now: number;
}): CheckInDecision {
  const { cup, entry, now } = input;
  if (entry === undefined || entry.state === "pending" || entry.state === "withdrawn") {
    return refuse("CUP_NOT_REGISTERED");
  }
  if (entry.state === "checked_in") {
    return { kind: "noop", reason: "CUP_ALREADY_CHECKED_IN" };
  }
  const open = doors(cup, now);
  if (entry.state !== "registered" || open === "closed") {
    return refuse("CUP_CHECK_IN_CLOSED");
  }
  if (open === "registration") {
    return refuse("CUP_CHECK_IN_NOT_OPEN");
  }
  return { kind: "move", attempt: entry.attempt, from: "registered", to: "checked_in", cupStates: OPEN_FOR_ENTRIES };
}

/** The three decisions as the lobby shows them: allowed, or the code of the reason. */
export function actionsFor(input: {
  readonly cup: Cup;
  readonly entry: Entry | undefined;
  readonly balance: number;
  readonly now: number;
}): CupActions {
  return {
    register: permission(decideRegister(input)),
    withdraw: permission(decideWithdraw(input)),
    checkIn: permission(decideCheckIn(input))
  };
}

/**
 * What is left to do for an entry whose command stopped half way, given what
 * the ledger says about the fee of its current attempt.
 *
 * - `pending` and the fee was taken: the attempt becomes an entry. A fee taken
 *   inside the check-in window is checked in at once, as the rules promise.
 * - `withdrawn` and the fee is still held: it goes back, the amount that was taken.
 * - `pending`, the fee was taken, but the cup has started meanwhile: too late for
 *   a place, so the attempt is withdrawn, and the rule above returns the fee.
 *
 * Both finish what the account asked for, so a repair and the command it races
 * with write the same thing.
 */
export function entryRepair(input: {
  readonly cup: Cup;
  readonly entry: Entry | undefined;
  readonly payment: EntryPayment | undefined;
}): EntryRepair {
  const { cup, entry, payment } = input;
  if (entry === undefined || payment === undefined || payment.refunded) {
    return { kind: "none" };
  }
  if (entry.state === "withdrawn") {
    return { kind: "refund", attempt: entry.attempt, amount: payment.amount };
  }
  if (entry.state !== "pending") {
    return { kind: "none" };
  }
  if (!OPEN_FOR_ENTRIES.includes(cup.state)) {
    return { kind: "move", attempt: entry.attempt, from: "pending", to: "withdrawn", cupStates: CLOSED_FOR_ENTRIES };
  }
  const to = checkInOpen(cup, payment.at) ? "checked_in" : "registered";
  return { kind: "move", attempt: entry.attempt, from: "pending", to, cupStates: OPEN_FOR_ENTRIES };
}

/** The attempt a registration would pay for, or `undefined` if the entry is past registering. */
function nextAttempt(entry: Entry | undefined): number | undefined {
  if (entry === undefined) {
    return 1;
  }
  if (entry.state === "pending") {
    return entry.attempt;
  }
  return entry.state === "withdrawn" ? entry.attempt + 1 : undefined;
}

function permission(decision: { readonly kind: string; readonly reason?: CupErrorCode }): Permission {
  return decision.reason === undefined ? { allowed: true } : { allowed: false, reason: decision.reason };
}
