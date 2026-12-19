/**
 * The life of one cup: its states, what an instant lets accounts do, and which
 * `Transition` the clock has made due.
 *
 * No clock and no database here: "now" is always an argument, so the server and
 * the client reach the same answer from the same cup.
 *
 *   registration --open_check_in--> check_in --start--> running --end_stage (the final's)--> finished --pay--> paid
 *                                              \--start (a field too small)--> cancelled --refund--> refunded
 *
 * `paid` and `refunded` are where a cup is over: the money is where it belongs,
 * the seed is shown, and the cup after it is the current one.
 */
import { CUP_CONFIG } from "./config.js";
import type { Outage } from "./recovery.js";
import { cupId, deadlines, localTime, nextStart, type LocalDateTime } from "./schedule.js";

export const CUP_STATES = [
  "registration",
  "check_in",
  "running",
  "finished",
  "paid",
  "cancelled",
  "refunded"
] as const;
export type CupState = (typeof CUP_STATES)[number];

/**
 * Why a cup was cancelled, as the database keeps it: fewer than the smallest
 * field checked in; its start was missed by more than its grace (the server
 * was down); or nobody could conduct it for longer than a running cup survives.
 */
export const CANCEL_REASONS = ["below_min_field", "start_missed", "server_down"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/**
 * Every reason the database keeps: the server's own above, and `admin`, the
 * owner cancelled the cup by hand in an emergency. A client words the reasons
 * it knows and shows a cancellation without a reason for one it does not.
 */
export const CUP_CANCEL_REASONS = [...CANCEL_REASONS, "admin"] as const;
export type CupCancelReason = (typeof CUP_CANCEL_REASONS)[number];

/**
 * A cup as anyone may see it. The `MasterSeed` is not part of it: only its
 * commitment, and only once check-in has opened.
 */
export interface Cup {
  /** `cup-<ISO year>-W<ISO week>`. */
  readonly id: string;
  readonly game: "poker";
  /** The start on the wall clock of `timeZone`: `2026-12-19T20:00`. */
  readonly localStart: string;
  readonly timeZone: string;
  /** The start as an instant, derived from the two fields above. */
  readonly startsAt: number;
  readonly state: CupState;
  /** Grows by one with every transition. */
  readonly rev: number;
  readonly entryFee: number;
  readonly guarantee: number;
  readonly seedCommitment: string | null;
  /** Only a cup that was cancelled has one, and keeps it when it is refunded. */
  readonly cancelReason: CupCancelReason | null;
}

/** What a cup lets accounts do at an instant. */
export type Doors = "registration" | "check_in" | "closed";

/** How far the stage a running cup is in has come: how many of its tables are complete. */
export interface StageProgress {
  /** Index of the stage, from 0. */
  readonly index: number;
  readonly tables: number;
  readonly complete: number;
}

export type Transition =
  | { readonly kind: "create"; readonly cup: Cup }
  | { readonly kind: "open_check_in"; readonly cupId: string; readonly rev: number }
  /** The start instant has come: the field is fixed, and the cup is drawn or cancelled. */
  | { readonly kind: "start"; readonly cupId: string; readonly rev: number }
  /** Every table of the stage is complete: the next stage is drawn, or after the final the cup is finished. */
  | { readonly kind: "end_stage"; readonly cupId: string; readonly rev: number; readonly stage: number }
  /** The final is over: its four finalists are paid their prizes, and the cup is `paid`. */
  | { readonly kind: "pay"; readonly cupId: string; readonly rev: number }
  /** The cup was cancelled: every fee it holds goes back, and the cup is `refunded`. */
  | { readonly kind: "refund"; readonly cupId: string; readonly rev: number }
  /** A cup in check-in or running cannot go on: it is cancelled, and refunded after. */
  | { readonly kind: "cancel"; readonly cupId: string; readonly rev: number; readonly reason: Exclude<CancelReason, "below_min_field"> }
  | { readonly kind: "none" };

/** The cup of the first start after `now`, as it is created. */
export function newCup(now: number): Cup {
  const { timeZone, ...rule } = CUP_CONFIG.schedule;
  const startsAt = nextStart(rule, timeZone, now);
  return {
    id: cupId(startsAt, timeZone),
    game: "poker",
    localStart: wallClock(localTime(startsAt, timeZone)),
    timeZone,
    startsAt,
    state: "registration",
    rev: 0,
    entryFee: CUP_CONFIG.entryFee,
    guarantee: CUP_CONFIG.guarantee,
    seedCommitment: null,
    cancelReason: null
  };
}

/** Whether nothing more happens to the cup: it is paid, or it is refunded. */
export function isOver(cup: Cup): boolean {
  return cup.state === "paid" || cup.state === "refunded";
}

/**
 * The cup that must exist at `now`. It is the cup of the first start after
 * `now`, unless the cup of that week is over already; then it is the cup of the
 * first week after it whose cup is not. `over` holds the ids of the cups that
 * are over.
 *
 * A cup is over before its week's start when it was cancelled before it, or
 * when its start was brought forward (the test environment does that): then
 * the next cup opens for registration at once, not on the old start instant.
 */
export function upcomingCup(now: number, over: readonly string[]): Cup {
  const next = newCup(now);
  return over.includes(next.id) ? upcomingCup(next.startsAt, over) : next;
}

/**
 * T1: creates the cup that must exist at `now`, unless it does. `known` is
 * every cup from the week of the first start after `now` on.
 */
export function dueCreation(now: number, known: readonly Cup[]): Transition {
  const upcoming = upcomingCup(now, known.filter(isOver).map((cup) => cup.id));
  return known.some((cup) => cup.id === upcoming.id) ? { kind: "none" } : { kind: "create", cup: upcoming };
}

/** Whether the check-in window of `cup` has opened by `instant`. */
export function checkInOpen(cup: Cup, instant: number): boolean {
  return instant >= deadlines(cup.startsAt).checkInOpensAt;
}

/**
 * Registration until check-in opens, check-in until the start, closed from the
 * start on. The clock opens check-in even while the row still says
 * `registration`; a row in `check_in` never goes back.
 */
export function doors(cup: Cup, now: number): Doors {
  if (now >= cup.startsAt) {
    return "closed";
  }
  if (cup.state === "check_in") {
    return "check_in";
  }
  if (cup.state !== "registration") {
    return "closed";
  }
  return checkInOpen(cup, now) ? "check_in" : "registration";
}

/**
 * The transition that is due for `cup` at `now`. `stage` is the progress of the
 * stage a running cup is in; without it nothing is due for a running cup. A
 * finished cup is paid and a cancelled one refunded as soon as anyone looks;
 * a cup that is over stays as it is.
 *
 * A start missed by more than `startGraceMs` cancels the cup: nobody waits that
 * long for a start that was promised. `down` is how long nobody could conduct
 * the cups, as `outage` judges it; a running cup that was down too long is
 * cancelled.
 */
export function dueTransition(cup: Cup, now: number, stage?: StageProgress, down: Outage = "none"): Transition {
  if (cup.state === "registration" && checkInOpen(cup, now)) {
    return { kind: "open_check_in", cupId: cup.id, rev: cup.rev };
  }
  if (cup.state === "check_in" && now > deadlines(cup.startsAt).startGraceEndsAt) {
    return { kind: "cancel", cupId: cup.id, rev: cup.rev, reason: "start_missed" };
  }
  if (cup.state === "check_in" && now >= cup.startsAt) {
    return { kind: "start", cupId: cup.id, rev: cup.rev };
  }
  if (cup.state === "running" && down === "too_long") {
    return { kind: "cancel", cupId: cup.id, rev: cup.rev, reason: "server_down" };
  }
  if (cup.state === "running" && stage !== undefined && stage.complete >= stage.tables) {
    return { kind: "end_stage", cupId: cup.id, rev: cup.rev, stage: stage.index };
  }
  if (cup.state === "finished") {
    return { kind: "pay", cupId: cup.id, rev: cup.rev };
  }
  if (cup.state === "cancelled") {
    return { kind: "refund", cupId: cup.id, rev: cup.rev };
  }
  return { kind: "none" };
}

function wallClock(local: LocalDateTime): string {
  const two = (part: number): string => String(part).padStart(2, "0");
  return `${local.year}-${two(local.month)}-${two(local.day)}T${two(local.hour)}:${two(local.minute)}`;
}
