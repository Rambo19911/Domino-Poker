import { GOLDEN_EVERY, WHEEL_FIELDS, WHEEL_RING, WHEEL_SPINS_A_DAY, type WheelStop, type WheelView } from "@domino-poker/shared";

import { DAY_MS, dayStartOf, utcDayKey, utcDayStart } from "../time/utcDay.js";

/** How long after midnight the spins of the day before can still be used. */
export const WHEEL_LATE_MS = 3_600_000;

/** What is known of an account's spins. */
export interface WheelRecord {
  readonly now: number;
  /** The games finished today, more than three too. */
  readonly earned: number;
  /** Today's ordinary spins. */
  readonly used: number;
  readonly earnedYesterday: number;
  readonly usedYesterday: number;
  /** On how many days the account has used an ordinary spin. */
  readonly days: number;
  readonly goldenUsed: number;
}

/** The name of a spin. A new one is given out only by `nextSpin`. */
export interface WheelRef {
  readonly ref: string;
  /** The UTC day it was earned on; `null`: a golden spin, which belongs to no day. */
  readonly day: string | null;
}

/** Gives a whole number from 0 up to `fields`, not included, each with the same chance. */
export type RandomInt = (fields: number) => number;

const GOLDEN_REF = /^wheel:gold:[1-9]\d{0,5}$/;
const DAY_REF = /^wheel:(\d{8}):[1-3]$/;

/** `undefined`: no spin can have this name. */
export function parseRef(text: string): WheelRef | undefined {
  if (GOLDEN_REF.test(text)) {
    return { ref: text, day: null };
  }
  const day = DAY_REF.exec(text)?.[1];
  return day === undefined || utcDayKey(dayStartOf(day)) !== day ? undefined : { ref: text, day };
}

/** The ref of the spin the account can make now: a golden one, then yesterday's, then today's. */
export function nextSpin(record: WheelRecord): string | null {
  if (goldenReady(record) > 0) {
    return `wheel:gold:${record.goldenUsed + 1}`;
  }
  const { day, earned, used } = spinDay(record);
  return used < earned ? `wheel:${day}:${used + 1}` : null;
}

export function wheelView(record: WheelRecord): WheelView {
  const ready = goldenReady(record);
  return {
    ...spinDay(record),
    next: nextSpin(record),
    goldenDays: ready > 0 ? GOLDEN_EVERY : record.days % GOLDEN_EVERY,
    goldenReady: ready
  };
}

/** Where an ordinary spin stands still, one stop after another until one does not lead on. */
export function drawSpin(randomInt: RandomInt): readonly WheelStop[] {
  const stops: WheelStop[] = [];
  for (;;) {
    const sector = randomInt(WHEEL_FIELDS.length);
    stops.push({ sector });
    const kind = WHEEL_FIELDS[sector]?.kind;
    if (kind !== "respin") {
      return kind === "ring" ? [...stops, ...drawGoldenSpin(randomInt)] : stops;
    }
  }
}

/** A golden spin goes straight to the ring. */
export function drawGoldenSpin(randomInt: RandomInt): readonly WheelStop[] {
  return [{ ring: randomInt(WHEEL_RING.length) }];
}

function goldenReady({ days, goldenUsed }: WheelRecord): number {
  return Math.floor(days / GOLDEN_EVERY) - goldenUsed;
}

/** The day whose ordinary spins are in play: yesterday while some of its spins are left and the hour of grace runs. */
function spinDay({ now, earned, used, earnedYesterday, usedYesterday }: WheelRecord): Pick<WheelView, "day" | "earned" | "used"> {
  const today = utcDayStart(now);
  const yesterday = marks(earnedYesterday, usedYesterday);
  return now < today + WHEEL_LATE_MS && yesterday.used < yesterday.earned
    ? { day: utcDayKey(today - DAY_MS), ...yesterday }
    : { day: utcDayKey(today), ...marks(earned, used) };
}

function marks(games: number, used: number): Pick<WheelView, "earned" | "used"> {
  // A ref ends in 1, 2 or 3 and is there once, so a day has no more used spins than that.
  return { earned: Math.min(games, WHEEL_SPINS_A_DAY) as WheelView["earned"], used: used as WheelView["used"] };
}
