import { describe, expect, it } from "vitest";

import { DAY_MS, dayStartOf, utcDayKey, utcDayStart } from "../../src/time/utcDay.js";

const START = Date.UTC(2026, 11, 24);

describe("a UTC day", () => {
  it("begins at midnight and holds every moment until the next", () => {
    for (const moment of [START, START + 1, START + DAY_MS - 1]) {
      expect(utcDayStart(moment)).toBe(START);
      expect(utcDayKey(moment)).toBe("20261224");
    }
    expect(utcDayStart(START + DAY_MS)).toBe(START + DAY_MS);
    expect(utcDayKey(START + DAY_MS)).toBe("20261225");
  });

  it("has a key of eight digits that gives its start back", () => {
    expect(utcDayKey(Date.UTC(2027, 0, 5, 23, 59))).toBe("20270105");
    for (const start of [START, Date.UTC(2027, 0, 5), Date.UTC(2028, 1, 29)]) expect(dayStartOf(utcDayKey(start))).toBe(start);
  });
});
