/**
 * When a cup starts.
 *
 * A future start is kept as wall-clock time in a zone; the UTC instant is
 * derived from it. Zone arithmetic uses `Intl.DateTimeFormat` only, and there
 * is no clock here: "now" is always an argument. Instants are Unix milliseconds.
 *
 * Around a daylight-saving change:
 * - a local time the clock skips starts later by the length of the jump
 *   (03:30 on a night that goes 03:00 -> 04:00 starts at 04:30);
 * - a local time that happens twice starts at the first one, once.
 */
import { CUP_CONFIG, type WeeklyRule } from "./config.js";

/** Wall-clock time without a zone. `month` is 1 to 12. */
export interface LocalDateTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

type LocalDate = Pick<LocalDateTime, "year" | "month" | "day">;

export interface StartDeadlines {
  /** From here players confirm they are present. */
  readonly checkInOpensAt: number;
  /** A cup the server has not begun by now is cancelled. */
  readonly startGraceEndsAt: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** The first start by `rule` in `timeZone` that is strictly after `now`. */
export function nextStart(rule: WeeklyRule, timeZone: string, now: number): number {
  const today = localTime(now, timeZone);
  const daysAhead = (rule.weekday - isoWeekday(today) + 7) % 7;
  const startIn = (days: number): number =>
    instantOf({ ...daysLater(today, days), hour: rule.hour, minute: rule.minute }, timeZone);
  const thisWeek = startIn(daysAhead);
  return thisWeek > now ? thisWeek : startIn(daysAhead + 7);
}

/** `cup-<ISO year>-W<ISO week>` of the start's date in the cup's zone. */
export function cupId(startsAt: number, timeZone: string): string {
  const { year, week } = isoWeek(localTime(startsAt, timeZone));
  return `cup-${year}-W${String(week).padStart(2, "0")}`;
}

export function deadlines(startsAt: number): StartDeadlines {
  return {
    checkInOpensAt: startsAt - CUP_CONFIG.checkInWindowMs,
    startGraceEndsAt: startsAt + CUP_CONFIG.startGraceMs
  };
}

/** What a clock in `timeZone` shows at `instant`. */
export function localTime(instant: number, timeZone: string): LocalDateTime {
  const { year, month, day, hour, minute } = clockOf(timeZone)(instant);
  return { year, month, day, hour, minute };
}

/** The instant a clock in `timeZone` shows `local` (see the top for skipped and repeated times). */
export function instantOf(local: LocalDateTime, timeZone: string): number {
  const clock = clockOf(timeZone);
  const offsetAt = (instant: number): number => asUtc(clock(instant)) - instant;
  const wall = asUtc({ ...local, second: 0 });
  // The zone's offset a day earlier and a day later: the same unless a change is near.
  const earlierRule = wall - offsetAt(wall - DAY_MS);
  const laterRule = wall - offsetAt(wall + DAY_MS);
  const shown = [earlierRule, laterRule].filter((instant) => instant + offsetAt(instant) === wall);
  // Nothing shows it: the clock skipped it, and the earlier rule lands past the jump.
  return shown.length > 0 ? Math.min(...shown) : earlierRule;
}

type Clock = (instant: number) => LocalDateTime & { readonly second: number };

function clockOf(timeZone: string): Clock {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    calendar: "gregory",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric"
  });
  return (instant) => {
    const read: Record<string, number> = {};
    for (const part of format.formatToParts(instant)) {
      read[part.type] = Number(part.value);
    }
    return {
      year: read.year!,
      month: read.month!,
      day: read.day!,
      hour: read.hour!,
      minute: read.minute!,
      second: read.second!
    };
  };
}

/** The wall-clock fields read as if they were UTC, whole seconds. */
function asUtc(local: LocalDateTime & { readonly second: number }): number {
  return Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
}

function daysLater(date: LocalDate, days: number): LocalDate {
  const later = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: later.getUTCFullYear(), month: later.getUTCMonth() + 1, day: later.getUTCDate() };
}

/** Monday is 1, Sunday is 7. */
function isoWeekday(date: LocalDate): number {
  return ((new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay() + 6) % 7) + 1;
}

/** A week belongs to the year its Thursday is in; week 1 holds the year's first Thursday. */
function isoWeek(date: LocalDate): { year: number; week: number } {
  const thursday = daysLater(date, 4 - isoWeekday(date));
  const sinceNewYear = Date.UTC(thursday.year, thursday.month - 1, thursday.day) - Date.UTC(thursday.year, 0, 1);
  return { year: thursday.year, week: Math.floor(sinceNewYear / WEEK_MS) + 1 };
}
