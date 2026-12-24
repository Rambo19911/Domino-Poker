import type { TreeView } from "./dominoTree.js";
import { WHEEL_FIELDS, WHEEL_RING } from "./economy.js";

/** Where the wheel or its ring stands still: a position in `WHEEL_FIELDS` or in `WHEEL_RING`. */
export type WheelStop = { readonly sector: number } | { readonly ring: number };

/** One spin as the server drew it. */
export interface WheelSpin {
  /** `wheel:<yyyymmdd>:<1-3>`, or `wheel:gold:<n>` for a golden one. */
  readonly ref: string;
  /** In the order they came: more than one after a new spin or when the ring opened. */
  readonly stops: readonly WheelStop[];
  readonly coins: number;
}

/** An account's spins as the page shows them. */
export interface WheelView {
  /** The UTC day the spins belong to, `yyyymmdd`; yesterday in the hour of grace. */
  readonly day: string;
  readonly earned: 0 | 1 | 2 | 3;
  readonly used: 0 | 1 | 2 | 3;
  /** The ref to ask for, a golden spin first; `null`: there is none. */
  readonly next: string | null;
  /** 0-6 days with a spin since the last golden one was earned, 7 while one waits. */
  readonly goldenDays: number;
  /** Golden spins that wait. */
  readonly goldenReady: number;
}

/** What waits for an account today: `GET /daily/rewards`. */
export interface DailyRewards {
  readonly serverDay: string;
  /** Seconds until the next UTC midnight. */
  readonly secondsUntilReset: number;
  readonly wheel: WheelView;
  /** Missing on a server without the tree. */
  readonly tree?: TreeView;
}

/** `POST /daily/wheel/spin`. */
export interface WheelSpinAnswer {
  readonly spin: WheelSpin;
  readonly balance: number;
  /** After the spin. */
  readonly wheel: WheelView;
}

/** What a golden spin pays on average. */
export function averageOfRing(): number {
  return sum(WHEEL_RING) / WHEEL_RING.length;
}

/** What an ordinary spin pays on average, the ring and new spins counted. */
export function averageOfSpin(): number {
  const paid = sum(WHEEL_FIELDS.map((field) => (field.kind === "ring" ? averageOfRing() : field.coins)));
  // A respin adds one more average: E = (paid + respins * E) / fields, solved for E.
  return paid / WHEEL_FIELDS.filter((field) => field.kind !== "respin").length;
}

/** What a spin with these stops pays. */
export function spinCoins(stops: readonly WheelStop[]): number {
  return sum(stops.map(coinsAt));
}

function coinsAt(stop: WheelStop): number {
  const coins = "ring" in stop ? WHEEL_RING[stop.ring] : WHEEL_FIELDS[stop.sector]?.coins;
  if (coins === undefined) throw new RangeError("The wheel has no such field.");
  return coins;
}

function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
