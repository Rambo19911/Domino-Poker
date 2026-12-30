import { describe, expect, it, vi } from "vitest";

import {
  countdownClock,
  countdownParts,
  formatDuration,
  formatInstant,
  formatList,
  formatNumber,
  formatSeconds,
  formatTimeZoneName,
  shortDays
} from "../../lib/text/format";
import { locales } from "../../lib/i18n";
import { pluralForm } from "../../lib/text/translate";

/** Saturday 20:00 in Riga. */
const START = Date.parse("2026-12-19T18:00:00Z");

/** Which kind of space a language puts between digits or before a unit is its own business. */
const plain = (text: string): string => text.replace(/\s/gu, " ");

describe("formatNumber", () => {
  it("groups thousands the way the app's language does", () => {
    expect(formatNumber("en", 3_220_000)).toBe("3,220,000");
    expect(formatNumber("de", 3_220_000)).toBe("3.220.000");
    expect(plain(formatNumber("fr", 20_000))).toBe("20 000");
    expect(formatNumber("en", 7)).toBe("7");
  });
});

describe("formatInstant: an instant on the user's own clock", () => {
  it("is Saturday evening in Riga and Sunday night in Tokyo", () => {
    expect(formatInstant("en", START, "full", "Europe/Riga")).toBe("Saturday 19 December at 20:00");
    expect(formatInstant("en", START, "full", "Asia/Tokyo")).toBe("Sunday 20 December at 03:00");
    expect(formatInstant("en", START, "full", "America/New_York")).toBe("Saturday 19 December at 13:00");
  });

  it("names the day in the app's language", () => {
    expect(formatInstant("lv", START, "full", "Europe/Riga")).toBe("sestdiena, 19. decembris 20:00");
    expect(formatInstant("de", START, "full", "Europe/Riga")).toBe("Samstag, 19. Dezember um 20:00");
  });

  it("tells a date of any year without the time", () => {
    expect(formatInstant("en", START, "date", "Europe/Riga")).toBe("19 December 2026");
    expect(formatInstant("lv", START, "date", "Europe/Riga")).toBe("2026. gada 19. decembris");
    expect(formatInstant("de", START, "date", "Asia/Tokyo")).toBe("20. Dezember 2026");
  });

  it("has a short form for the wheel branch, a day form and a bare time", () => {
    expect(formatInstant("en", START, "short", "Europe/Riga")).toBe("Sat 20:00");
    expect(formatInstant("en", START, "day", "Europe/Riga")).toBe("Saturday 20:00");
    expect(formatInstant("en", START, "time", "Europe/Riga")).toBe("20:00");
    expect(formatInstant("en", START - 15 * 60_000, "time", "Asia/Tokyo")).toBe("02:45");
  });
});

describe("shortDays: so many days, where there is room for a sign only", () => {
  it("is the number and one letter in every language, without a space or a dot", () => {
    for (const { code } of locales) for (const days of [1, 2, 12, 140]) expect(shortDays(code, days), code).toMatch(new RegExp(`^${days}\\p{L}$`, "u"));
  });

  it("has the letter people know: the day's own where a language has one", () => {
    expect((["lv", "en", "de", "fr", "it", "hu", "et", "ro", "uk", "be"] as const).map((locale) => shortDays(locale, 12))).toEqual(["12d", "12d", "12T", "12j", "12g", "12n", "12p", "12z", "12д", "12д"]);
  });
});

describe("countdownParts: what is left until an instant", () => {
  it("splits the time left into days, hours, minutes and seconds", () => {
    const left = ((3 * 24 + 4) * 60 + 12) * 60_000 + 9_000;
    expect(countdownParts(left)).toEqual({ days: 3, hours: 4, minutes: 12, seconds: 9 });
    // A day has 24 hours, and the last of them is the 23rd.
    expect(countdownParts((23 * 60 + 59) * 60_000 + 59_000)).toEqual({ days: 0, hours: 23, minutes: 59, seconds: 59 });
    expect(countdownParts(24 * 60 * 60_000 + 13 * 60 * 60_000)).toEqual({ days: 1, hours: 13, minutes: 0, seconds: 0 });
  });

  it("shows a started second as a whole one, and zero only at the instant", () => {
    expect(countdownParts(1)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
    expect(countdownParts(1_000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
    expect(countdownParts(1_001)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 2 });
    expect(countdownParts(59_001)).toEqual({ days: 0, hours: 0, minutes: 1, seconds: 0 });
    expect(countdownParts(0)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });

  it("never goes below zero", () => {
    expect(countdownParts(-5_000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
});

describe("countdownClock: the running digits", () => {
  it("is hours, minutes and seconds while an hour or more is left", () => {
    expect(countdownClock({ days: 3, hours: 4, minutes: 12, seconds: 9 })).toBe("04:12:09");
    expect(countdownClock({ days: 0, hours: 1, minutes: 0, seconds: 0 })).toBe("01:00:00");
  });

  it("is minutes and seconds inside the last hour", () => {
    expect(countdownClock({ days: 0, hours: 0, minutes: 14, seconds: 32 })).toBe("14:32");
    expect(countdownClock({ days: 0, hours: 0, minutes: 0, seconds: 9 })).toBe("0:09");
    expect(countdownClock({ days: 0, hours: 0, minutes: 0, seconds: 0 })).toBe("0:00");
  });

  it("keeps the hours when days are left, even zero hours", () => {
    expect(countdownClock({ days: 1, hours: 0, minutes: 5, seconds: 0 })).toBe("00:05:00");
  });
});

describe("formatDuration: a length in minutes, in the language's own short units", () => {
  it("is minutes below an hour, hours and minutes above", () => {
    expect(plain(formatDuration("fr", 23))).toBe("23 min");
    expect(plain(formatDuration("fr", 66))).toBe("1 h 6 min");
    expect(plain(formatDuration("fr", 120))).toBe("2 h");
    expect(plain(formatDuration("lv", 132))).toBe("2 st. 12 min");
  });

  it("rounds to whole minutes", () => {
    expect(plain(formatDuration("fr", 23.1))).toBe("23 min");
    expect(plain(formatDuration("fr", 59.6))).toBe("1 h");
    expect(plain(formatDuration("fr", 0))).toBe("0 min");
  });
});

describe("formatList", () => {
  it("joins with the language's own and, or its own or", () => {
    expect(formatList("en", ["50", "25", "15", "10"], "conjunction")).toBe("50, 25, 15 and 10");
    expect(formatList("lv", ["8", "32", "128"], "disjunction")).toBe("8, 32 vai 128");
  });
});

describe("formatSeconds", () => {
  it("keeps the number and its unit on one line in every language", () => {
    for (const locale of ["en", "lv", "uk", "de", "hu"] as const) {
      const text = formatSeconds(locale, 30);
      expect(text, locale).toContain("30");
      expect(text, locale).not.toMatch(/[ \t]/u);
    }
    expect(formatSeconds("lv", 30)).toBe("30\u00a0sek.");
  });
});

describe("formatTimeZoneName: a zone as the language calls it, the same in winter and in summer", () => {
  const WINTER = Date.UTC(2026, 0, 10, 8, 0);
  const SUMMER = Date.UTC(2026, 6, 11, 7, 0);

  it("names the zone in the app's language", () => {
    expect(formatTimeZoneName("en", "Europe/Riga", WINTER)).toBe("Eastern European Time");
    expect(formatTimeZoneName("lv", "Europe/Riga", WINTER)).toBe("Austrumeiropas laiks");
    expect(formatTimeZoneName("de", "Europe/Riga", WINTER)).toBe("Osteuropäische Zeit");
  });

  it("names the zone it is given", () => {
    expect(formatTimeZoneName("en", "Europe/Paris", WINTER)).toBe("Central European Time");
  });

  it("does not turn to summer time: the name holds all year", () => {
    expect(formatTimeZoneName("en", "Europe/Riga", SUMMER)).toBe("Eastern European Time");
    expect(formatTimeZoneName("lv", "Europe/Riga", SUMMER)).toBe(formatTimeZoneName("lv", "Europe/Riga", WINTER));
  });

  it("is the name alone, with nothing of the date", () => {
    for (const code of ["en", "lv", "fi", "uk", "hu"] as const) expect(formatTimeZoneName(code, "Europe/Riga", WINTER), code).not.toMatch(/\d/u);
  });
});

describe("a browser that knows no Belarusian, as Chrome", () => {
  /** What such a browser does with a language: it takes the next that is asked for, and its own in the end. */
  const without = <T extends new (locales?: string | string[], options?: never) => object>(Known: T): T =>
    new Proxy(Known, { construct: (target, [locales, options]) => new target([...[locales as string[]].flat().filter((tag) => tag !== "be"), "lv"], options as never) });

  it("writes lists, numbers and the forms of words as Ukrainian does, which are the same, and never in the browser's own language", () => {
    vi.stubGlobal("Intl", { ...Object.fromEntries(Object.getOwnPropertyNames(Intl).map((name) => [name, Intl[name as keyof typeof Intl]])), ListFormat: without(Intl.ListFormat), PluralRules: without(Intl.PluralRules), NumberFormat: without(Intl.NumberFormat) });
    expect(formatList("be", ["20", "50"], "conjunction")).toBe("20 і 50");
    expect(formatNumber("be", 1234567.5)).toBe("1\u00a0234\u00a0567,5");
    expect(pluralForm("be", { one: "one", few: "few", many: "many", other: "other" }, 5)).toBe("many");
    vi.unstubAllGlobals();
  });
});
