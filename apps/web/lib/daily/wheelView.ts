import {
  averageOfRing,
  averageOfSpin,
  GOLDEN_EVERY,
  spinCoins,
  WHEEL_FIELDS,
  WHEEL_RING,
  WHEEL_SPINS_A_DAY,
  type DailyRewards,
  type WheelSpin,
  type WheelView
} from "@domino-poker/shared";

import type { Locale } from "../i18n";
import { formatList, formatNumber } from "../text/format";
import { dailyTexts } from "./texts";

/** What the wheel is doing. While it turns, `WheelView` is already the one after the spin. */
export type WheelPhase =
  | { readonly kind: "still" }
  /** `at`: what is seen meanwhile; without it the disc, all bright. */
  | { readonly kind: "turning"; readonly at?: WheelPlace }
  /** It stands on the arrows, and turns again. */
  | { readonly kind: "respin" }
  /** It stands on 0-0, and the ring opens. */
  | { readonly kind: "ringOpens" }
  | { readonly kind: "paid"; readonly spin: WheelSpin }
  /** The server did not make the spin. */
  | { readonly kind: "failed" };

export interface WheelHead {
  readonly words: string;
  /** The words are the coins that were won. */
  readonly isPrize: boolean;
}

export interface WheelButton {
  readonly label: string;
  /** `null`: there is nothing to do until tomorrow. */
  readonly does: "spin" | "skip" | "play" | null;
}

export interface WheelPlace {
  /** The ring in place of the disc. */
  readonly ring: boolean;
  /** The field that lies under the pointer and is lit; `null`: none, all of them are bright. */
  readonly field: number | null;
}

const RESPIN = WHEEL_FIELDS.findIndex(({ kind }) => kind === "respin");

/** The day's spins that can be used. */
const ready = ({ earned, used }: WheelView): number => earned - used;

export function wheelHead(view: WheelView, phase: WheelPhase, locale: Locale): WheelHead {
  return phase.kind === "paid"
    ? { words: `+${formatNumber(locale, phase.spin.coins)}`, isPrize: true }
    : { words: headWords(view, phase.kind, locale), isPrize: false };
}

function headWords(view: WheelView, kind: Exclude<WheelPhase["kind"], "paid">, locale: Locale): string {
  const t = dailyTexts(locale);
  switch (kind) {
    case "failed":
      return t("wheelError");
    case "respin":
      return t("wheelRespin", { coins: spinCoins([{ sector: RESPIN }]) });
    case "ringOpens":
      return t("wheelRingOpens");
    case "turning":
      return dayWords(view, locale);
    case "still":
      return view.goldenReady > 0 ? t("wheelGoldenTitle") : dayWords(view, locale);
  }
}

function dayWords(view: WheelView, locale: Locale): string {
  const t = dailyTexts(locale);
  if (ready(view) > 0) return t("wheelReady", { count: ready(view) });
  return t(view.earned < WHEEL_SPINS_A_DAY ? "wheelNone" : "wheelDone");
}

export function wheelButton(view: WheelView, { kind }: WheelPhase, locale: Locale): WheelButton {
  const t = dailyTexts(locale);
  if (kind === "turning" || kind === "respin" || kind === "ringOpens") return { label: t("wheelSkip"), does: "skip" };
  if (view.goldenReady > 0) return { label: t("wheelGolden"), does: "spin" };
  if (ready(view) > 0) return { label: t("wheelSpin"), does: "spin" };
  if (view.earned < WHEEL_SPINS_A_DAY) return { label: t("wheelPlay"), does: "play" };
  return { label: t("wheelTomorrow"), does: null };
}

export function wheelPlace(view: WheelView, phase: WheelPhase): WheelPlace {
  switch (phase.kind) {
    case "paid":
      return placeOf(phase.spin);
    case "respin":
      return { ring: false, field: RESPIN };
    case "ringOpens":
      return { ring: true, field: null };
    case "turning":
      return phase.at ?? { ring: false, field: null };
    case "still":
    case "failed":
      return { ring: view.goldenReady > 0, field: null };
  }
}

/** A golden spin waits or is being turned: only then the ring's prizes and odds are told, not whenever the ring is seen. */
export function isGolden(view: WheelView, phase: WheelPhase): boolean {
  switch (phase.kind) {
    case "turning":
      return phase.at?.ring === true;
    case "respin":
    case "ringOpens":
      return false;
    case "still":
    case "failed":
    case "paid":
      return view.goldenReady > 0;
  }
}

/** Where a spin came to its end. */
function placeOf({ stops }: WheelSpin): WheelPlace {
  const last = stops.at(-1);
  if (last === undefined) return { ring: false, field: null };
  return "ring" in last ? { ring: true, field: last.ring } : { ring: false, field: last.sector };
}

/** The day's spins from the first to the last. `none`: a game has to be finished for it. */
export function spinMarks({ earned, used }: WheelView): readonly ("used" | "ready" | "none")[] {
  return Array.from({ length: WHEEL_SPINS_A_DAY }, (_, nth) => (nth < used ? "used" : nth < earned ? "ready" : "none"));
}

/** `spinMarks` for a screen reader. */
export function marksWords(view: WheelView, locale: Locale): string {
  return dailyTexts(locale)("wheelMarks", { ready: ready(view), used: view.used, spins: WHEEL_SPINS_A_DAY });
}

export function goldenWords({ goldenDays, goldenReady }: WheelView, locale: Locale): string {
  const t = dailyTexts(locale);
  return goldenReady > 0 ? t("wheelGoldenReady") : t("wheelGoldenIn", { count: GOLDEN_EVERY - goldenDays });
}

/** The fields of the wheel, the best first; 0-0 is worth what the ring pays. */
export const WHEEL_PRIZES = [...WHEEL_FIELDS].reverse().sort((a, b) => worth(b) - worth(a));

function worth({ kind, coins }: (typeof WHEEL_FIELDS)[number]): number {
  return kind === "ring" ? averageOfRing() : coins;
}

/** The amounts of the ring, the best first, and how many fields each has. */
export const RING_PRIZES = [...new Set(WHEEL_RING)]
  .sort((a, b) => b - a)
  .map((coins) => ({ coins, fields: WHEEL_RING.filter((each) => each === coins).length }));

/** The chances and the average: of the wheel with its ring, or of the ring alone. */
export function oddsWords(ring: boolean, locale: Locale): readonly string[] {
  const t = dailyTexts(locale);
  const ofRing = { prizes: ringWords(locale), fields: WHEEL_RING.length };
  return ring
    ? [t("wheelGoldenOdds", { ...ofRing, average: averageOfRing() })]
    : [t("wheelOdds", { fields: WHEEL_FIELDS.length, coins: spinCoins([{ sector: RESPIN }]) }), t("wheelRingOdds", { ...ofRing, average: averageOfSpin() })];
}

/** "3 × 5,000, 3 × 10,000, 20,000 and 50,000". No line ends inside an amount. */
function ringWords(locale: Locale): string {
  const amounts = [...RING_PRIZES].reverse().map(({ coins, fields }) => (fields > 1 ? `${fields}\u00a0×\u00a0` : "") + formatNumber(locale, coins));
  return formatList(locale, amounts, "conjunction");
}

/** Yesterday's spins are used up to one o'clock UTC: so long before the next midnight. */
const LATE_ENDS_BEFORE_RESET_MS = 23 * 3_600_000;

/** The spins are yesterday's: the hour after midnight in which they can still be used. */
export function isLate({ serverDay, wheel }: DailyRewards): boolean {
  return wheel.day < serverDay;
}

/** Until when the spins on the screen can be used; `resetAt` is the next UTC midnight by the same clock. */
export function spinsEndAt(rewards: DailyRewards, resetAt: number): number {
  return isLate(rewards) ? resetAt - LATE_ENDS_BEFORE_RESET_MS : resetAt;
}
