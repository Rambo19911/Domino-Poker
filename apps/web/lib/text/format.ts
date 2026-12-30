import type { Locale } from "../i18n";

import { intlLocale, intlTags } from "./translate";

/**
 * Numbers, instants, lengths and lists in the app's language.
 *
 * The language is the app's, never the browser's. An instant is shown on the
 * user's own clock: `timeZone` is only given by tests; without it `Intl` uses
 * the device's zone.
 */

export function formatNumber(locale: Locale, value: number): string {
  return new Intl.NumberFormat(intlTags(locale)).format(value);
}

/**
 * - `full`: weekday, day, month and time ("Saturday 19 December at 20:00")
 * - `day`: weekday and time ("Saturday 19:45")
 * - `short`: short weekday and time ("Sat 20:00")
 * - `time`: the time alone ("20:00")
 * - `date`: the day of a year, without the time ("19 December 2026")
 * - `dateTime`: the day of a year, and the time ("19 December 2026 at 20:00")
 */
export type InstantStyle = "full" | "day" | "short" | "time" | "date" | "dateTime";

const TIME = { hour: "2-digit", minute: "2-digit" } as const;

const DATE = { day: "numeric", month: "long", year: "numeric" } as const;

const INSTANT_STYLES: Readonly<Record<InstantStyle, Intl.DateTimeFormatOptions>> = {
  full: { weekday: "long", day: "numeric", month: "long", ...TIME },
  day: { weekday: "long", ...TIME },
  short: { weekday: "short", ...TIME },
  time: TIME,
  date: DATE,
  dateTime: { ...DATE, ...TIME }
};

export function formatInstant(locale: Locale, instant: number, style: InstantStyle, timeZone?: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    ...INSTANT_STYLES[style],
    ...(timeZone === undefined ? {} : { timeZone })
  }).format(instant);
}

/**
 * A time zone as the language calls it, by the name that holds in winter and
 * in summer alike ("Eastern European Time"): for a wall-clock time that is said
 * once and read all year.
 */
export function formatTimeZoneName(locale: Locale, timeZone: string, instant: number): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone, timeZoneName: "longGeneric" })
    .formatToParts(instant)
    .filter((part) => part.type === "timeZoneName")
    .map((part) => part.value)
    .join("");
}

export interface CountdownParts {
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
}

/** The time left, never below zero. A second that has begun counts whole, so zero shows only at the instant. */
export function countdownParts(msLeft: number): CountdownParts {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor(total / 3_600) % 24,
    minutes: Math.floor(total / 60) % 60,
    seconds: total % 60
  };
}

/** `04:12:09` while an hour or more is left (days are shown beside it), `14:32` inside the last hour. */
export function countdownClock(parts: CountdownParts): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  if (parts.days > 0 || parts.hours > 0) {
    return `${two(parts.hours)}:${two(parts.minutes)}:${two(parts.seconds)}`;
  }
  return `${parts.minutes}:${two(parts.seconds)}`;
}

/** The letter each language has for a day in a short time. Finnish has two for it ("pv"), and its "p" is a point: there it is the "d" all know. */
const DAY_LETTER: Readonly<Record<Locale, string>> = {
  en: "d", lv: "d", et: "p", lt: "d", pl: "d", de: "T", fr: "j", es: "d", sv: "d", no: "d", fi: "d",
  da: "d", it: "g", nl: "d", cs: "d", uk: "д", ro: "z", pt: "d", sk: "d", hu: "n", be: "д"
};

/** So many days since or until something, in a row or a counter: "1d", "12d". In a sentence they are words. */
export function shortDays(locale: Locale, days: number): string {
  return `${formatNumber(locale, days)}${DAY_LETTER[locale]}`;
}

/** A length in whole minutes with the language's short units: "23 min", "2 h 12 min". */
export function formatDuration(locale: Locale, minutes: number): string {
  const whole = Math.round(minutes);
  const unit = (value: number, name: "hour" | "minute"): string =>
    new Intl.NumberFormat(intlLocale(locale), { style: "unit", unit: name, unitDisplay: "short" }).format(value);
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  if (hours === 0) return unit(rest, "minute");
  return rest === 0 ? unit(hours, "hour") : `${unit(hours, "hour")} ${unit(rest, "minute")}`;
}

/** A length in whole seconds with the language's short unit: "60 secs", "60 sek." */
export function formatSeconds(locale: Locale, seconds: number): string {
  // One line: a narrow box must not break "30" from its unit.
  return new Intl.NumberFormat(intlLocale(locale), { style: "unit", unit: "second", unitDisplay: "short" }).format(seconds).replace(/ /gu, "\u00a0");
}

export function formatList(locale: Locale, items: readonly string[], type: "conjunction" | "disjunction"): string {
  return new Intl.ListFormat(intlTags(locale), { type }).format(items);
}
