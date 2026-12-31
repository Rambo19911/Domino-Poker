import type { league } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import { intlLocale, intlTags } from "../text/translate";

/** What the league's window works out of the player's own week, as the server tells it. */

export type OwnWeek = Extract<league.MyLeague, { readonly status: "open" }>;
export type LeagueDay = OwnWeek["days"][number];

/** What there is to do with the points of this week. `best`: the week to beat, once the level asks for nothing more. */
export interface Goal {
  readonly next: { readonly is: "toGoUp" | "toStay"; readonly missing: number } | { readonly is: "enoughToGoUp" | "enoughButFive" } | null;
  readonly best: { readonly is: "toBeat"; readonly points: number } | { readonly is: "beaten" } | null;
}

export function goalOf(week: Pick<OwnWeek, "up" | "stay" | "points" | "bestWeek">): Goal {
  const next = nextOf(week);
  return { next, best: next !== null && "missing" in next ? null : bestOf(week) };
}

function nextOf({ up, stay }: Pick<OwnWeek, "up" | "stay">): Goal["next"] {
  if (up !== null) {
    if (up.missing > 0) return { is: "toGoUp", missing: up.missing };
    return { is: up.isLimited ? "enoughButFive" : "enoughToGoUp" };
  }
  return stay !== null && stay.missing > 0 ? { is: "toStay", missing: stay.missing } : null;
}

function bestOf({ points, bestWeek }: Pick<OwnWeek, "points" | "bestWeek">): Goal["best"] {
  if (bestWeek === null) return null;
  return points > bestWeek ? { is: "beaten" } : { is: "toBeat", points: bestWeek };
}

/** The bar of the week's points, in parts of a hundred. `today`: what the day has added to them. `afterUp`: from where the words of `up` end to the end of the bar. */
export interface Gauge {
  readonly points: number;
  readonly today: number;
  readonly stay: number | null;
  readonly up: number | null;
  readonly afterUp: number;
}

/** So much of the bar is taken by what the level asks for; the rest shows that there is more. */
const ASKED_PART = 0.9;

export function gaugeOf({ points, up, stay, days, today }: Pick<OwnWeek, "points" | "up" | "stay" | "days" | "today">): Gauge {
  const whole = Math.max((up ?? stay)!.at / ASKED_PART, points);
  const at = (value: number): number => (100 * value) / whole;
  const day = days.find((one) => one.day === today);
  return { points: at(points), today: day?.state === "counted" ? at(day.points) : 0, stay: stay && at(stay.at), up: up && at(up.at), afterUp: up === null ? 0 : 100 * ASKED_PART - at(up.at) };
}

/**
 * How a day is shown: its points, or that it was missed, or nothing yet. The days before a newcomer's first game were
 * nobody's to miss, so nothing is said of them.
 */
export type DayShown = { readonly is: "points"; readonly points: number } | { readonly is: "missed" } | { readonly is: "empty" };

export function daysShown({ days, bestWeek }: Pick<OwnWeek, "days" | "bestWeek">): readonly DayShown[] {
  const isNewcomer = bestWeek === null;
  const first = days.findIndex(({ state }) => state !== "missed");
  return days.map((day, nth) => {
    if (day.state === "counted") return { is: "points", points: day.points };
    return day.state === "missed" && !(isNewcomer && nth < first) ? { is: "missed" } : { is: "empty" };
  });
}

/** The name of a day, which is told as `yyyymmdd` in UTC: its letter over a narrow column, or the whole word. */
export function weekdayOf(locale: Locale, day: string, style: "narrow" | "long"): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { weekday: style, timeZone: "UTC" }).format(momentOf(day));
}

const momentOf = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6)));
const DAY_MS = 86_400_000;
const TO_SUNDAY_MS = 6 * DAY_MS;

/** When a day of the league is over for everybody. */
export const dayEndOf = (day: string): number => momentOf(day) + DAY_MS;

/** From when to when a week was, which is named by its Monday: "21 – 27 Dec". */
export function weekDates(locale: Locale, week: string): string {
  const monday = momentOf(week);
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "short", timeZone: "UTC" }).formatRange(monday, monday + TO_SUNDAY_MS);
}

/** Points that are added or taken off: "+41", "−12". */
export function signed(locale: Locale, points: number): string {
  return new Intl.NumberFormat(intlTags(locale), { signDisplay: "exceptZero" }).format(points).replace("-", "−");
}
