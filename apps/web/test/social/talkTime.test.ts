import { afterEach, describe, expect, it, vi } from "vitest";

import { locales } from "../../lib/i18n";
import { dayStart, talkTime } from "../../lib/social/talkTime";

afterEach(() => void vi.restoreAllMocks());

const at = (year: number, month: number, day: number, hour = 12, minute = 0): number => new Date(year, month - 1, day, hour, minute).getTime();
const today = dayStart(at(2026, 12, 29));

describe("the times of a talk", () => {
  it("are on a clock of 24 hours, and days go from midnight to midnight", () => {
    const { clock, day } = talkTime("en");
    expect(clock(at(2026, 12, 29, 19, 41))).toBe("19:41");
    expect([at(2026, 12, 29, 0, 0), at(2026, 12, 28, 23, 59), at(2026, 12, 28, 0, 0), at(2026, 12, 27, 23, 59)].map((one) => day(one, today))).toEqual(["Today", "Yesterday", "Yesterday", "27 December"]);
  });

  it("call a line of today so also when this computer's clock is behind", () => {
    expect(talkTime("en").day(at(2026, 12, 30, 0, 5), today)).toBe("Today");
  });

  it("say the year of another one", () => {
    expect(talkTime("en").day(at(2025, 12, 28), today)).toBe("28 December 2025");
  });

  it("have a capital letter in every language", () => {
    for (const { code: locale } of locales) {
      const word = talkTime(locale).day(today, today);
      expect(word.charAt(0), `${locale}: ${word}`).toBe(word.charAt(0).toUpperCase());
    }
  });

  it("are numbers where the browser does not know the language, and not another one's words", () => {
    vi.spyOn(Intl.DateTimeFormat, "supportedLocalesOf").mockReturnValue([]);
    const { day } = talkTime("be");
    expect(day(today, today)).toMatch(/^29\.12\.?$/u);
    expect(day(at(2026, 12, 3), today)).toMatch(/^0?3\.12\.?$/u);
  });
});
