import { describe, expect, it } from "vitest";

import { league } from "../../src/index.js";

const { dayOf, weekOf } = league;
const at = (moment: string): number => Date.parse(moment);

describe("a day of the league", () => {
  it("goes from 00:00 UTC to the next 00:00 UTC, wherever the player is", () => {
    expect(dayOf(at("2027-01-03T00:00:00.000Z"))).toBe("20270103");
    expect(dayOf(at("2027-01-03T23:59:59.999Z"))).toBe("20270103");
    expect(dayOf(at("2027-01-04T00:00:00.000Z"))).toBe("20270104");
    // Monday morning in Riga, and still Sunday for the league.
    expect(dayOf(at("2027-01-04T01:30:00.000+02:00"))).toBe("20270103");
  });

  it("has a name that is the greater text when the day is later, over the end of a month and of a year too", () => {
    const names = ["2026-09-30", "2026-10-01", "2026-12-31", "2027-01-01", "2028-02-29", "2028-03-01"].map((day) => dayOf(at(day)));
    expect(names).toEqual(["20260930", "20261001", "20261231", "20270101", "20280229", "20280301"]);
    expect([...names].sort()).toEqual(names);
  });
});

describe("a week of the league", () => {
  it("ends with Sunday: 23:59:59 and Monday 00:00 UTC are two weeks", () => {
    expect(weekOf(at("2027-01-03T23:59:59.000Z"))).toBe("20261228");
    expect(weekOf(at("2027-01-03T23:59:59.999Z"))).toBe("20261228");
    expect(weekOf(at("2027-01-04T00:00:00.000Z"))).toBe("20270104");
  });

  it("has seven days, Monday to Sunday, and is named by the first of them", () => {
    const days = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"].map(at);
    expect(days.map(weekOf)).toEqual(days.map(() => dayOf(days[0]!)));
    expect(new Set(days.map(dayOf)).size).toBe(7);
  });
});
