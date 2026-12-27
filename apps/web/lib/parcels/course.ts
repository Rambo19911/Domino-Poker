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
  /** It stands still. When it stirs is for the row to say (turns.ts). */
  | { readonly is: "waiting" }
  /** `nth`: the how-manieth stir of its row this is. */
  | { readonly is: "stirring"; readonly since: number; readonly nth: number }
  /** It has been pressed while another one is open, and knocks in its place until that is over. */
  | { readonly is: "called"; readonly since: number; readonly answer: Answer | null }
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

/** What the time alone does not say: `calm`, no motion is wanted; `resting`, nobody sees it; `awaited`, another one was pressed after it. */
export interface Circumstances {
  readonly calm: boolean;
  readonly resting: boolean;
  readonly awaited: boolean;
}

const ARRIVES_MS = 640;
/** No press sends an open one away before it has been seen for so long: who presses twice means the opening, and not already its end. */
export const GLANCE_MS = 500;
/** One coin starts for the purse this much after the one before, and flies this long. */
export const COIN_AFTER_MS = 14;
export const COIN_FLIES_MS = 620;
const LEAVES_MS = 840;
/** After this long an open parcel is as it stays. */
export const SETTLED_MS = 9_999;

/** The states that end by themselves, or could. */
type Timed = Exclude<Course, { readonly is: "coming" | "waiting" | "gone" }>;
type Asked = Extract<Course, { readonly is: "called" | "opening" }>;

/** How long it stays in a state; null: until something from outside moves it. */
function lasts(course: Timed, kind: ParcelKind, awaited: boolean): number | null {
  switch (course.is) {
    case "arriving":
      return ARRIVES_MS;
    case "stirring":
      return stirLasts(course.nth);
    case "called":
    case "opening":
      return waitsForTurn(course) ? null : knocksFor(course, kind);
    case "settling":
      return settleLasts(kind);
    case "open":
      return isReadFor(kind, awaited);
    case "leaving":
      return LEAVES_MS + WRAPPINGS[kind].coins * COIN_AFTER_MS;
  }
}

/** It is known what is in it, and only the one before it has to be over. */
const waitsForTurn = ({ is, answer }: Asked): boolean => is === "called" && answer?.comes === true;

function isReadFor(kind: ParcelKind, awaited: boolean): number | null {
  const { hold } = WRAPPINGS[kind];
  return awaited ? GLANCE_MS : hold;
}

/** Until the answer, and never less than the shortest opening: a press that is refused at once is seen to have been heard. */
function knocksFor({ since, answer }: Asked, kind: ParcelKind): number | null {
  if (answer === null) return null;
  const { burst, draws } = WRAPPINGS[kind];
  return Math.max(burst - draws, answer.at - since) + (answer.comes ? draws : 0);
}

/** Without motion only what is read and what is asked take their time. */
function lastsStill(course: Timed, kind: ParcelKind, awaited: boolean): number | null {
  switch (course.is) {
    case "called":
    case "opening":
      return course.answer === null || waitsForTurn(course) ? null : course.answer.at - course.since;
    case "open":
      return isReadFor(kind, awaited);
    default:
      return 0;
  }
}

/** When it goes on by itself; null: only something from outside moves it. */
export function dueAt(course: Course, kind: ParcelKind, { calm, resting, awaited }: Circumstances): number | null {
  if (resting || course.is === "coming" || course.is === "waiting" || course.is === "gone") return null;
  const ms = (calm ? lastsStill : lasts)(course, kind, awaited);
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
    case "stirring":
    case "called":
    case "settling":
      return { is: "waiting" };
    case "opening":
      return answered(course, at, calm);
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
    case "called":
      return course.answer?.comes === false ? { is: "waiting" } : course;
    case "opening":
      return course.answer === null ? course : rested(after(course, now, true), now);
    case "open":
      return { is: "open", since: now - SETTLED_MS, seen: now };
    default:
      return course;
  }
}

/** It is seen again: it shows what came from now on. */
export const seenAgain = (course: Course, now: number): Course => (course.is === "open" ? { ...course, seen: now } : course);

/** It is drawn over the window, and not in its place. */
export type InAir = Extract<Course, { readonly is: "opening" | "settling" | "open" | "leaving" }>;
export const isInAir = (course: Pick<Course, "is">): course is InAir => course.is === "opening" || course.is === "settling" || course.is === "open" || course.is === "leaving";

/** Something in it moves by itself. A waiting one stands still. */
export const isMoving = (course: Course): boolean => course.is !== "coming" && course.is !== "waiting" && course.is !== "gone";
