import type { Locale } from "../i18n";
import { ordinal } from "./ordinal";
import { formatDuration, formatInstant, formatList, formatSeconds, type InstantStyle } from "../text/format";

/**
 * How the cup's screens write instants and lengths: in the app's language and
 * on the user's own clock. `timeZone` is given only by tests.
 */
export interface CupFormat {
  readonly locale: Locale;
  instant(instant: number, style: InstantStyle): string;
  /** A length of milliseconds as whole seconds with their short unit. */
  seconds(ms: number): string;
  /** A length of milliseconds as minutes, or hours and minutes, with their short units. */
  minutes(ms: number): string;
  list(items: readonly string[]): string;
  /** A place as the language writes it: "3rd", "3.", "3e". Every place the cup tells goes through this. */
  place(n: number): string;
}

export function cupFormat(locale: Locale, timeZone?: string): CupFormat {
  return {
    locale,
    instant: (instant, style) => formatInstant(locale, instant, style, timeZone),
    seconds: (ms) => formatSeconds(locale, Math.round(ms / 1000)),
    minutes: (ms) => formatDuration(locale, ms / 60_000),
    list: (items) => formatList(locale, items, "conjunction"),
    place: (n) => ordinal(locale, n)
  };
}
