/**
 * The life of one cup: its states, what an instant lets accounts do, and which
 * `Transition` the clock has made due.
 *
 * No clock and no database here: "now" is always an argument, so the server and
 * the client reach the same answer from the same cup.
 *
 *   registration --open_check_in--> check_in --start--> running --end_stage (the final's)--> finished
 *                                              \--start (a field too small)--> cancelled
 */
import { CUP_CONFIG } from "./config.js";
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
    seedCommitment: null
  };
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
 * The transition that is due for `cup` at `now`. `cup` is the row of the next
 * start, or `undefined` when there is none yet. `stage` is the progress of the
 * stage a running cup is in; without it nothing is due for a running cup. A
 * cup that is finished or cancelled stays as it is.
 */
export function dueTransition(cup: Cup | undefined, now: number, stage?: StageProgress): Transition {
  if (cup === undefined) {
    return { kind: "create", cup: newCup(now) };
  }
  if (cup.state === "registration" && checkInOpen(cup, now)) {
    return { kind: "open_check_in", cupId: cup.id, rev: cup.rev };
  }
  if (cup.state === "check_in" && now >= cup.startsAt) {
    return { kind: "start", cupId: cup.id, rev: cup.rev };
  }
  if (cup.state === "running" && stage !== undefined && stage.complete >= stage.tables) {
    return { kind: "end_stage", cupId: cup.id, rev: cup.rev, stage: stage.index };
  }
  return { kind: "none" };
}

function wallClock(local: LocalDateTime): string {
  const two = (part: number): string => String(part).padStart(2, "0");
  return `${local.year}-${two(local.month)}-${two(local.day)}T${two(local.hour)}:${two(local.minute)}`;
}
