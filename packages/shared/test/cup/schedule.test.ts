import { describe, expect, it } from "vitest";

import { CUP_CONFIG, type WeeklyRule } from "../../src/cup/config.js";
import { cupId, deadlines, instantOf, localTime, nextStart } from "../../src/cup/schedule.js";

const RIGA = "Europe/Riga";
const SATURDAY_20: WeeklyRule = { weekday: 6, hour: 20, minute: 0 };
const SUNDAY_0330: WeeklyRule = { weekday: 7, hour: 3, minute: 30 };
const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

const at = (iso: string): number => {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) throw new Error(`bad test instant ${iso}`);
  return instant;
};
const utc = (instant: number): string => new Date(instant).toISOString();
/** Wall clock in a zone as "Sat 2026-12-19 20:00", read independently of the module. */
function wall(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date(instant));
  const part = (type: string): string => parts.find((p) => p.type === type)!.value;
  return `${part("weekday")} ${part("year")}-${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

describe("nextStart: Saturday 20:00 in Riga", () => {
  it("is 18:00 UTC in winter and 17:00 UTC in summer", () => {
    expect(utc(nextStart(SATURDAY_20, RIGA, at("2026-12-17T12:00:00Z")))).toBe("2026-12-19T18:00:00.000Z");
    expect(utc(nextStart(SATURDAY_20, RIGA, at("2026-07-01T00:00:00Z")))).toBe("2026-07-04T17:00:00.000Z");
  });

  it("reads the schedule of CUP_CONFIG", () => {
    const { timeZone, ...rule } = CUP_CONFIG.schedule;
    expect(utc(nextStart(rule, timeZone, at("2026-12-17T12:00:00Z")))).toBe("2026-12-19T08:00:00.000Z");
    expect(utc(nextStart(rule, timeZone, at("2026-07-01T00:00:00Z")))).toBe("2026-07-04T07:00:00.000Z");
  });

  it("is strictly after now: one millisecond before the start it is this start, at the start the next", () => {
    const start = at("2026-12-19T18:00:00Z");
    expect(nextStart(SATURDAY_20, RIGA, start - 1)).toBe(start);
    expect(nextStart(SATURDAY_20, RIGA, start)).toBe(start + WEEK);
    expect(nextStart(SATURDAY_20, RIGA, start + 1)).toBe(start + WEEK);
  });

  it("counts the day in Riga, not in UTC", () => {
    // Friday 23:30 UTC is already Saturday 01:30 in Riga: the cup is today.
    expect(utc(nextStart(SATURDAY_20, RIGA, at("2026-12-18T23:30:00Z")))).toBe("2026-12-19T18:00:00.000Z");
    // Saturday 22:30 UTC is already Sunday 00:30 in Riga: six days to go.
    expect(utc(nextStart(SATURDAY_20, RIGA, at("2026-12-19T22:30:00Z")))).toBe("2026-12-26T18:00:00.000Z");
  });

  it("keeps 20:00 on the wall across the spring change: that week is an hour shorter", () => {
    const before = nextStart(SATURDAY_20, RIGA, at("2026-03-27T00:00:00Z"));
    const after = nextStart(SATURDAY_20, RIGA, before);

    expect(utc(before)).toBe("2026-03-28T18:00:00.000Z");
    expect(utc(after)).toBe("2026-04-04T17:00:00.000Z");
    expect(after - before).toBe(WEEK - HOUR);
  });

  it("keeps 20:00 on the wall across the autumn change: that week is an hour longer", () => {
    const before = nextStart(SATURDAY_20, RIGA, at("2026-10-23T00:00:00Z"));
    const after = nextStart(SATURDAY_20, RIGA, before);

    expect(utc(before)).toBe("2026-10-24T17:00:00.000Z");
    expect(utc(after)).toBe("2026-10-31T18:00:00.000Z");
    expect(after - before).toBe(WEEK + HOUR);
  });

  it("over five years every start is Saturday 20:00 on a Riga clock, one per week, each with its own id", () => {
    const seenIds = new Set<string>();
    const gaps = new Map<number, number>();
    let start = nextStart(SATURDAY_20, RIGA, at("2026-01-01T00:00:00Z"));
    for (let week = 0; week < 261; week += 1) {
      expect(wall(start, RIGA), utc(start)).toMatch(/^Sat \d{4}-\d{2}-\d{2} 20:00$/);
      seenIds.add(cupId(start, RIGA));
      // From any moment inside the week, the next start is the same one.
      const next = nextStart(SATURDAY_20, RIGA, start);
      expect(nextStart(SATURDAY_20, RIGA, start + 3 * 24 * HOUR + 12_345)).toBe(next);
      expect(nextStart(SATURDAY_20, RIGA, next - 1)).toBe(next);
      gaps.set(next - start, (gaps.get(next - start) ?? 0) + 1);
      start = next;
    }
    expect(seenIds.size).toBe(261);
    // Five springs and five autumns; every other week is exactly seven days.
    expect(Object.fromEntries(gaps)).toEqual({ [WEEK - HOUR]: 5, [WEEK + HOUR]: 5, [WEEK]: 251 });
  });
});

describe("nextStart: local times the clock skips or repeats", () => {
  it("a time the clock skips starts as late as the skipped hour: 03:30 becomes 04:30", () => {
    // Riga, Sunday 2026-03-29: 03:00 jumps to 04:00, so 03:30 does not exist.
    const start = nextStart(SUNDAY_0330, RIGA, at("2026-03-27T00:00:00Z"));

    expect(utc(start)).toBe("2026-03-29T01:30:00.000Z");
    expect(wall(start, RIGA)).toBe("Sun 2026-03-29 04:30");
    // The Sundays around it are ordinary.
    expect(utc(nextStart(SUNDAY_0330, RIGA, at("2026-03-20T00:00:00Z")))).toBe("2026-03-22T01:30:00.000Z");
    expect(utc(nextStart(SUNDAY_0330, RIGA, start))).toBe("2026-04-05T00:30:00.000Z");
  });

  it("a time that happens twice starts at the first one, and only once", () => {
    // Riga, Sunday 2026-10-25: 04:00 falls back to 03:00, so 03:30 happens at 00:30 and 01:30 UTC.
    const first = at("2026-10-25T00:30:00Z");

    expect(nextStart(SUNDAY_0330, RIGA, at("2026-10-24T12:00:00Z"))).toBe(first);
    expect(wall(first, RIGA)).toBe("Sun 2026-10-25 03:30");
    expect(wall(first + HOUR, RIGA)).toBe("Sun 2026-10-25 03:30");
    // At or after the first one, including between the two, the next start is a week on.
    for (const now of [first, first + HOUR / 2, first + HOUR, first + 2 * HOUR]) {
      expect(utc(nextStart(SUNDAY_0330, RIGA, now)), utc(now)).toBe("2026-11-01T01:30:00.000Z");
    }
  });

  it("handles a half-hour jump: Lord Howe skips 02:00 to 02:30", () => {
    const rule: WeeklyRule = { weekday: 7, hour: 2, minute: 15 };
    const start = nextStart(rule, "Australia/Lord_Howe", at("2026-10-01T00:00:00Z"));

    expect(utc(start)).toBe("2026-10-03T15:45:00.000Z");
    expect(wall(start, "Australia/Lord_Howe")).toBe("Sun 2026-10-04 02:45");
  });

  it("counts the day in the zone when UTC is already a day ahead", () => {
    // Saturday 19:00 in New York is Sunday 00:00 UTC: the cup is in one hour, not next week.
    expect(utc(nextStart(SATURDAY_20, "America/New_York", at("2026-12-20T00:00:00Z")))).toBe("2026-12-20T01:00:00.000Z");
    // One hour later it has started; the next one is a week on.
    expect(utc(nextStart(SATURDAY_20, "America/New_York", at("2026-12-20T01:00:00Z")))).toBe("2026-12-27T01:00:00.000Z");
  });

  it("uses the new offset for a start later on the day the clocks change", () => {
    const sunday20: WeeklyRule = { weekday: 7, hour: 20, minute: 0 };

    // Riga went to summer time at 03:00 that morning: 20:00 is 17:00 UTC.
    expect(utc(nextStart(sunday20, RIGA, at("2026-03-28T12:00:00Z")))).toBe("2026-03-29T17:00:00.000Z");
    // Riga went back to winter time at 04:00 that morning: 20:00 is 18:00 UTC.
    expect(utc(nextStart(sunday20, RIGA, at("2026-10-24T12:00:00Z")))).toBe("2026-10-25T18:00:00.000Z");
    // And the old offset for a start on the day before a change.
    expect(utc(nextStart(SATURDAY_20, RIGA, at("2026-10-24T12:00:00Z")))).toBe("2026-10-24T17:00:00.000Z");
  });

  it("works west of Greenwich and with a half-hour offset", () => {
    // 20:00 in New York is 01:00 UTC on Sunday in winter, 00:00 UTC in summer.
    expect(utc(nextStart(SATURDAY_20, "America/New_York", at("2026-12-17T12:00:00Z")))).toBe("2026-12-20T01:00:00.000Z");
    expect(utc(nextStart(SATURDAY_20, "America/New_York", at("2026-07-01T12:00:00Z")))).toBe("2026-07-05T00:00:00.000Z");
    expect(utc(nextStart(SATURDAY_20, "Asia/Kolkata", at("2026-12-17T12:00:00Z")))).toBe("2026-12-19T14:30:00.000Z");
  });
});

describe("cupId", () => {
  const idOfNext = (now: string): string => cupId(nextStart(SATURDAY_20, RIGA, at(now)), RIGA);

  it("is cup-<ISO year>-W<ISO week> of the local start date", () => {
    expect(idOfNext("2026-12-17T12:00:00Z")).toBe("cup-2026-W51");
    expect(idOfNext("2026-07-01T00:00:00Z")).toBe("cup-2026-W27");
  });

  it("writes the week with two digits", () => {
    expect(idOfNext("2027-01-04T00:00:00Z")).toBe("cup-2027-W01");
    expect(idOfNext("2026-02-23T00:00:00Z")).toBe("cup-2026-W09");
  });

  it("puts the first Saturday of January in the last week of the old ISO year", () => {
    // Saturday 2027-01-02 is in week 53 of 2026.
    expect(idOfNext("2026-12-27T00:00:00Z")).toBe("cup-2026-W53");
    // Saturday 2028-01-01 is in week 52 of 2027.
    expect(idOfNext("2027-12-27T00:00:00Z")).toBe("cup-2027-W52");
    // Saturday 2033-01-01 is in week 53 of 2032.
    expect(idOfNext("2032-12-27T00:00:00Z")).toBe("cup-2032-W53");
    // Saturday 2026-01-03 is already week 1 of 2026.
    expect(idOfNext("2025-12-29T00:00:00Z")).toBe("cup-2026-W01");
  });

  it("puts a late-December Monday in week 1 of the new ISO year", () => {
    const monday = nextStart({ weekday: 1, hour: 20, minute: 0 }, RIGA, at("2025-12-27T00:00:00Z"));

    expect(utc(monday)).toBe("2025-12-29T18:00:00.000Z");
    expect(cupId(monday, RIGA)).toBe("cup-2026-W01");
  });

  it("uses the date in the cup's zone, not the UTC date", () => {
    // Monday 2027-01-04 00:30 in Riga is still Sunday 2027-01-03 in UTC.
    const start = at("2027-01-03T22:30:00Z");

    expect(cupId(start, RIGA)).toBe("cup-2027-W01");
    expect(cupId(start, "UTC")).toBe("cup-2026-W53");
  });

  it("matches the ordinal-day formula of ISO 8601 for every day from 2020 to 2035", () => {
    // week = floor((day of year - weekday + 10) / 7), then wrapped at the year ends.
    const weeksIn = (year: number): number => {
      const p = (y: number) => (y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400)) % 7;
      return p(year) === 4 || p(year - 1) === 3 ? 53 : 52;
    };
    for (let day = at("2020-01-01T12:00:00Z"); day < at("2036-01-01T00:00:00Z"); day += 24 * HOUR) {
      const date = new Date(day);
      const year = date.getUTCFullYear();
      const ordinal = Math.round((day - Date.UTC(year, 0, 1, 12)) / (24 * HOUR)) + 1;
      const weekday = date.getUTCDay() === 0 ? 7 : date.getUTCDay();
      let week = Math.floor((ordinal - weekday + 10) / 7);
      let isoYear = year;
      if (week < 1) {
        isoYear = year - 1;
        week = weeksIn(isoYear);
      } else if (week > weeksIn(year)) {
        isoYear = year + 1;
        week = 1;
      }
      expect(cupId(day, "UTC"), utc(day)).toBe(`cup-${isoYear}-W${String(week).padStart(2, "0")}`);
    }
  });
});

describe("deadlines", () => {
  it("opens check-in 15 minutes before the start and lets the server begin for 10 minutes after it", () => {
    expect(deadlines(at("2026-12-19T18:00:00Z"))).toEqual({
      checkInOpensAt: at("2026-12-19T17:45:00Z"),
      startGraceEndsAt: at("2026-12-19T18:10:00Z")
    });
  });
});

describe("localTime and instantOf", () => {
  it("read a zone's wall clock and go back", () => {
    const start = at("2026-12-19T18:00:00Z");

    expect(localTime(start, RIGA)).toEqual({ year: 2026, month: 12, day: 19, hour: 20, minute: 0 });
    expect(instantOf({ year: 2026, month: 12, day: 19, hour: 20, minute: 0 }, RIGA)).toBe(start);
    expect(localTime(at("2026-07-04T21:05:59Z"), RIGA)).toEqual({ year: 2026, month: 7, day: 5, hour: 0, minute: 5 });
  });

  it("give the stored local start back its instant, so a cup survives a change of zone rules", () => {
    const start = nextStart(SATURDAY_20, RIGA, at("2027-03-25T00:00:00Z"));

    expect(instantOf(localTime(start, RIGA), RIGA)).toBe(start);
    expect(utc(instantOf(localTime(start, RIGA), "UTC"))).toBe("2027-03-27T20:00:00.000Z");
  });
});
