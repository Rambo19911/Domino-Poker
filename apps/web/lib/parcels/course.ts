import { settleLasts, stirLasts } from "./pose";
import { WRAPPINGS } from "./wrappings";
import type { ParcelKind } from "./parcelKind";

/**
 * What a parcel goes through, and when it goes on by itself. Every time is the clock's
 * (`performance.now()`), so a slow computer shows fewer pictures and is not late.
 */
export type Course =
  /** Its pictures are not there yet. */
  | { readonly is: "coming" }
  | { readonly is: "arriving"; readonly since: number }
  /** `stirs`: how often it has stirred since it came. */
  | { readonly is: "waiting"; readonly since: number; readonly stirs: number }
  | { readonly is: "stirring"; readonly since: number; readonly stirs: number }
  /** It has been pressed, and knocks until it is known what is in it. */
  | { readonly is: "opening"; readonly since: number; readonly answer: Answer | null }
  /** Nothing came: it goes back to its place. */
  | { readonly is: "settling"; readonly since: number }
  /** `since`: when its lid jumped, as the picture has it. `seen`: since when it is looked at. */
  | { readonly is: "open"; readonly since: number; readonly seen: number }
  | { readonly is: "leaving"; readonly since: number; readonly opened: number }
  | { readonly is: "gone" };

/** What became of the question a press is. */
export interface Answer {
  /** It has something in it; else it stays shut. */
  readonly comes: boolean;
  readonly at: number;
}

/** What the time alone does not say: `calm`, no motion is wanted; `resting`, nobody sees it; `near`, the pointer is on it. */
export interface Circumstances {
  readonly calm: boolean;
  readonly resting: boolean;
  readonly near: boolean;
}

const ARRIVES_MS = 640;
/** One that nobody opens stirs less and less often. */
const PAUSES_MS = [2_200, 3_400, 5_000, 8_000, 14_000];
/** One coin starts for the purse this much after the one before, and flies this long. */
export const COIN_AFTER_MS = 14;
export const COIN_FLIES_MS = 620;
const LEAVES_MS = 840;
/** After this long an open parcel is as it stays. */
export const SETTLED_MS = 9_999;

/** The states that end by themselves, or could. */
type Timed = Exclude<Course, { readonly is: "coming" | "gone" }>;

/** How long it stays in a state; null: until something from outside moves it. */
function lasts(course: Timed, kind: ParcelKind, near: boolean): number | null {
  const { hold, coins } = WRAPPINGS[kind];
  switch (course.is) {
    case "arriving":
      return ARRIVES_MS;
    case "waiting":
      return near ? null : PAUSES_MS[Math.min(course.stirs, PAUSES_MS.length - 1)]!;
    case "stirring":
      return stirLasts(course.stirs);
    case "opening":
      return knocksFor(course, kind);
    case "settling":
      return settleLasts(kind);
    case "open":
      return hold;
    case "leaving":
      return LEAVES_MS + coins * COIN_AFTER_MS;
  }
}

/** Until the answer, and never less than the shortest opening: a press that is refused at once is seen to have been heard. */
function knocksFor({ since, answer }: Extract<Course, { readonly is: "opening" }>, kind: ParcelKind): number | null {
  if (answer === null) return null;
  const { burst, draws } = WRAPPINGS[kind];
  return Math.max(burst - draws, answer.at - since) + (answer.comes ? draws : 0);
}

/** Without motion only what is read and what is asked take their time. */
function lastsStill(course: Timed, kind: ParcelKind): number | null {
  switch (course.is) {
    case "waiting":
      return null;
    case "opening":
      return course.answer === null ? null : course.answer.at - course.since;
    case "open":
      return WRAPPINGS[kind].hold;
    default:
      return 0;
  }
}

/** When it goes on by itself; null: only something from outside moves it. */
export function dueAt(course: Course, kind: ParcelKind, { calm, resting, near }: Circumstances): number | null {
  if (resting || course.is === "coming" || course.is === "gone") return null;
  const ms = calm ? lastsStill(course, kind) : lasts(course, kind, near);
  if (ms === null) return null;
  return (course.is === "open" ? course.seen : course.since) + ms;
}

/** With nothing in it, it stays shut. Without motion it is open at once, as it stays. */
function answered({ answer }: Extract<Course, { readonly is: "opening" }>, at: number, calm: boolean): Course {
  if (answer?.comes !== true) return { is: "settling", since: at };
  return { is: "open", since: calm ? at - SETTLED_MS : at, seen: at };
}

/** What comes after it, from `at` on. */
export function after(course: Course, at: number, calm: boolean): Course {
  switch (course.is) {
    case "arriving":
      return { is: "waiting", since: at, stirs: 0 };
    case "waiting":
      return { is: "stirring", since: at, stirs: course.stirs };
    case "stirring":
      return { is: "waiting", since: at, stirs: course.stirs + 1 };
    case "opening":
      return answered(course, at, calm);
    case "settling":
      return { is: "waiting", since: at, stirs: 0 };
    case "open":
      return { is: "leaving", since: at, opened: course.since };
    case "leaving":
      return { is: "gone" };
    default:
      return course;
  }
}

/** Nobody sees it any more: whatever moves has ended, and an opening has opened, or waits for its answer. */
export function rested(course: Course, now: number): Course {
  switch (course.is) {
    case "arriving":
    case "stirring":
    case "settling":
    case "leaving":
      return after(course, now, true);
    case "opening":
      return course.answer === null ? course : rested(after(course, now, true), now);
    case "open":
      return { is: "open", since: now - SETTLED_MS, seen: now };
    default:
      return course;
  }
}

/** It is seen again: it waits, or shows what came, from now on. */
export function seenAgain(course: Course, now: number): Course {
  if (course.is === "waiting") return { ...course, since: now };
  return course.is === "open" ? { ...course, seen: now } : course;
}

/** Something in it moves by itself. A waiting one stands still. */
export const isMoving = (course: Course): boolean => course.is !== "coming" && course.is !== "waiting" && course.is !== "gone";
