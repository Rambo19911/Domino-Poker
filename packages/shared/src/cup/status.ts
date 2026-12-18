/**
 * What a cup's view means for the one who looks at it: the phase the cup is in,
 * and the code and parameters of the "what happens to me" bar.
 *
 * One decision in one place: a client turns these codes into text and buttons
 * and derives nothing of its own. Pure: the view in, the status out. The view
 * carries the server's clock, so there is no "now" here either.
 */
import type { CupErrorCode } from "../errors.js";

import { plan, type Stage } from "./plan.js";
import type { CupAccountView, CupSummary, CupView } from "./view.js";

/**
 * - `registration`: entries come and go; check-in has not opened.
 * - `check_in`: the window before the start; entries still come.
 * - `starting`: the start instant has passed and the field is being drawn.
 * - `running`, `finished`, `cancelled`: as the cup's row says; a cup that was
 *   paid is finished, one that was refunded is cancelled.
 */
export type CupPhase = "registration" | "check_in" | "starting" | "running" | "finished" | "cancelled";

/** Whether the account may register now; if not, why, and how many coins it is short of the fee. */
export type RegisterOffer =
  | {
      readonly allowed: true;
      /** Inside the check-in window a registration is a check-in too, and cannot be withdrawn. */
      readonly checkedInAtOnce: boolean;
    }
  | { readonly allowed: false; readonly reason: "CUP_INSUFFICIENT_COINS"; readonly missingCoins: number }
  | { readonly allowed: false; readonly reason: Exclude<CupErrorCode, "CUP_INSUFFICIENT_COINS"> };

export type CupPlayerStatus =
  /** Not signed in. `entriesOpen`: an account could still take a place. */
  | { readonly code: "guest"; readonly entriesOpen: boolean }
  | { readonly code: "not_registered"; readonly register: RegisterOffer }
  | { readonly code: "registered"; readonly checkInOpensAt: number; readonly canWithdraw: boolean }
  /** Registered, and the window is open: the place is lost at `deadline`, the start. */
  | { readonly code: "check_in_open"; readonly deadline: number }
  | { readonly code: "checked_in"; readonly startsAt: number }
  | { readonly code: "playing"; readonly stage: Stage; readonly tableNo: number }
  /** In the cup, with no table at this instant. */
  | { readonly code: "awaiting_table" }
  | { readonly code: "eliminated"; readonly stage: Stage | null }
  | { readonly code: "finalist"; readonly place: number | null }
  /** Registered, but the start came without a check-in: the fee stays in the pool. */
  | { readonly code: "no_show" }
  /** The cup was cancelled. `feeHeld`: the account paid a fee that this returns. */
  | { readonly code: "cancelled"; readonly feeHeld: boolean };

export interface CupStatus {
  readonly phase: CupPhase;
  readonly player: CupPlayerStatus;
}

export function cupStatus(view: CupView): CupStatus {
  const phase = cupPhase(view.cup, view.now);
  return { phase, player: view.me === undefined ? guest(phase) : playerStatus(view.cup, view.me, phase) };
}

function cupPhase(cup: CupSummary, now: number): CupPhase {
  switch (cup.state) {
    case "running":
      return "running";
    case "finished":
    case "paid":
      return "finished";
    case "cancelled":
    case "refunded":
      return "cancelled";
    case "registration":
    case "check_in":
      if (now >= cup.startsAt) {
        return "starting";
      }
      // The clock opens check-in even while the row still says registration.
      return cup.state === "check_in" || now >= cup.checkInOpensAt ? "check_in" : "registration";
  }
}

function guest(phase: CupPhase): CupPlayerStatus {
  return { code: "guest", entriesOpen: phase === "registration" || phase === "check_in" };
}

function playerStatus(cup: CupSummary, me: CupAccountView, phase: CupPhase): CupPlayerStatus {
  const entry = me.entry?.state;
  if (phase === "cancelled") {
    return { code: "cancelled", feeHeld: entry !== undefined && entry !== "withdrawn" };
  }
  switch (entry) {
    case undefined:
    case "pending":
    case "withdrawn":
      return { code: "not_registered", register: registerOffer(cup, me, phase) };
    case "registered":
      return registered(cup, me);
    case "checked_in":
      return { code: "checked_in", startsAt: cup.startsAt };
    case "no_show":
      return { code: "no_show" };
    case "playing":
      return me.standing?.kind === "playing"
        ? { code: "playing", stage: stageAt(cup.checkedIn, me.standing.stage), tableNo: me.standing.tableNo }
        : { code: "awaiting_table" };
    case "eliminated":
      return { code: "eliminated", stage: me.standing?.kind === "eliminated" ? stageAt(cup.checkedIn, me.standing.stage) : null };
    case "finalist":
      return { code: "finalist", place: me.standing?.kind === "finalist" ? me.standing.place : null };
  }
}

function registerOffer(cup: CupSummary, me: CupAccountView, phase: CupPhase): RegisterOffer {
  const permission = me.actions.register;
  if (permission.allowed) {
    return { allowed: true, checkedInAtOnce: phase === "check_in" };
  }
  if (permission.reason === "CUP_INSUFFICIENT_COINS") {
    return { allowed: false, reason: permission.reason, missingCoins: cup.entryFee - me.balance };
  }
  return { allowed: false, reason: permission.reason };
}

function registered(cup: CupSummary, me: CupAccountView): CupPlayerStatus {
  const checkIn = me.actions.checkIn;
  if (checkIn.allowed) {
    return { code: "check_in_open", deadline: cup.startsAt };
  }
  if (checkIn.reason === "CUP_CHECK_IN_NOT_OPEN") {
    return { code: "registered", checkInOpensAt: cup.checkInOpensAt, canWithdraw: me.actions.withdraw.allowed };
  }
  // The window closed on a registered entry: at the start it is taken out of the draw.
  return { code: "no_show" };
}

/**
 * The stage an index names in the plan of a field of `fieldSize` players. An
 * index past the plan is read as its last stage.
 */
export function stageAt(fieldSize: number, index: number): Stage {
  const stages = plan(fieldSize);
  return stages[Math.min(index, stages.length - 1)]!;
}
