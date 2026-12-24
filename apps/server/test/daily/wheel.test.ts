import { randomInt } from "node:crypto";

import { averageOfSpin, spinCoins, WHEEL_FIELDS, WHEEL_RING } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { drawGoldenSpin, drawSpin, nextSpin, parseRef, wheelView, type WheelRecord } from "../../src/daily/wheel.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MIDNIGHT = Date.UTC(2026, 11, 24);
const NOON = MIDNIGHT + 12 * HOUR;

const record = (over: Partial<WheelRecord> = {}): WheelRecord => ({
  now: NOON,
  earned: 0,
  used: 0,
  earnedYesterday: 0,
  usedYesterday: 0,
  days: 0,
  goldenUsed: 0,
  ...over
});

/** A source of numbers that gives these, one after another. */
function numbers(...list: readonly number[]): (fields: number) => number {
  const left = [...list];
  return (fields) => {
    const number = left.shift();
    if (number === undefined || number >= fields) throw new Error("not a number that was to be drawn");
    return number;
  };
}

describe("the next spin", () => {
  it("is the golden one right after the first ordinary spin of the 7th day, and still a month later", () => {
    expect(nextSpin(record({ earned: 2, used: 0, days: 6 }))).toBe("wheel:20261224:1");
    expect(nextSpin(record({ earned: 2, used: 1, days: 7 }))).toBe("wheel:gold:1");
    expect(nextSpin(record({ now: NOON + 31 * DAY, days: 7 }))).toBe("wheel:gold:1");
    expect(nextSpin(record({ earned: 2, used: 1, days: 7, goldenUsed: 1 }))).toBe("wheel:20261224:2");
  });

  it("is one for each finished game, three at most", () => {
    const refs = (earned: number) => [0, 1, 2, 3].map((used) => nextSpin(record({ earned, used })));
    expect(refs(0)).toEqual([null, null, null, null]);
    expect(refs(1)).toEqual(["wheel:20261224:1", null, null, null]);
    for (const games of [3, 4, 50]) expect(refs(games)).toEqual(["wheel:20261224:1", "wheel:20261224:2", "wheel:20261224:3", null]);
  });

  it("is yesterday's until one o'clock, before today's and after a golden one", () => {
    const both = { earned: 1, earnedYesterday: 2, usedYesterday: 1 };
    const at = (now: number, over: Partial<WheelRecord> = {}) => nextSpin(record({ ...both, now, ...over }));
    expect(at(MIDNIGHT)).toBe("wheel:20261223:2");
    expect(at(MIDNIGHT + HOUR - 1)).toBe("wheel:20261223:2");
    expect(at(MIDNIGHT + HOUR)).toBe("wheel:20261224:1");
    expect(at(MIDNIGHT, { usedYesterday: 2 })).toBe("wheel:20261224:1");
    expect(at(MIDNIGHT, { earnedYesterday: 5, usedYesterday: 3 })).toBe("wheel:20261224:1");
    expect(at(MIDNIGHT, { days: 7 })).toBe("wheel:gold:1");
  });
});

describe("what the page is told", () => {
  it("has the marks of the day the spins belong to", () => {
    expect(wheelView(record({ earned: 5, used: 1 }))).toEqual({ day: "20261224", earned: 3, used: 1, next: "wheel:20261224:2", goldenDays: 0, goldenReady: 0 });
    const night = { now: MIDNIGHT + 1, earned: 1, earnedYesterday: 4 };
    expect(wheelView(record({ ...night, usedYesterday: 2 }))).toMatchObject({ day: "20261223", earned: 3, used: 2 });
    expect(wheelView(record({ ...night, usedYesterday: 3 }))).toMatchObject({ day: "20261224", earned: 1, used: 0 });
  });

  it("counts the days to a golden spin, and stands at seven while one waits", () => {
    const golden = (days: number, goldenUsed: number) => {
      const { goldenDays, goldenReady } = wheelView(record({ days, goldenUsed }));
      return [goldenDays, goldenReady];
    };
    expect(golden(6, 0)).toEqual([6, 0]);
    expect(golden(7, 0)).toEqual([7, 1]);
    expect(golden(7, 1)).toEqual([0, 0]);
    expect(golden(15, 0)).toEqual([7, 2]);
    expect(golden(15, 2)).toEqual([1, 0]);
  });
});

describe("a ref", () => {
  it("names a spin of a day or a golden one", () => {
    expect(parseRef("wheel:20261224:3")).toEqual({ ref: "wheel:20261224:3", day: "20261224" });
    expect(parseRef("wheel:gold:12")).toEqual({ ref: "wheel:gold:12", day: null });
  });

  it.each([
    "",
    "wheel:20261224:0",
    "wheel:20261224:4",
    "wheel:20261224:01",
    "wheel:20261224:11",
    "wheel:20261324:1",
    "wheel:20260230:1",
    "wheel:00000000:1",
    "wheel:2026122:1",
    "wheel:gold:0",
    "wheel:gold:01",
    "wheel:gold:-1",
    "wheel:gold:1000000",
    "wheel:gold:",
    "xwheel:gold:1",
    "wheel:gold:1\n",
    "wheel:gold:1:1"
  ])("%j is none", (text) => {
    expect(parseRef(text)).toBeUndefined();
  });
});

describe("the draw", () => {
  it("goes on over the arrows and into the ring", () => {
    expect(drawSpin(numbers(6))).toEqual([{ sector: 6 }]);
    expect(drawSpin(numbers(5, 5, 0, 7))).toEqual([{ sector: 5 }, { sector: 5 }, { sector: 0 }, { ring: 7 }]);
    expect(drawGoldenSpin(numbers(4))).toEqual([{ ring: 4 }]);
  });

  it("gives every field the same chance: 100,000 draws for each are within 2 % of its share", () => {
    const fields = WHEEL_FIELDS.map(() => 0);
    const ring = WHEEL_RING.map(() => 0);
    let coins = 0;
    // So many that chance alone stays within 0.4 %, for the numbers are the server's real ones.
    const spins = 100_000 * WHEEL_FIELDS.length;
    for (let i = 0; i < spins; i += 1) {
      const stops = drawSpin(randomInt);
      coins += spinCoins(stops);
      for (const stop of stops) if ("sector" in stop) fields[stop.sector]! += 1;
    }
    for (let i = 0; i < 100_000 * WHEEL_RING.length; i += 1) for (const stop of drawGoldenSpin(randomInt)) if ("ring" in stop) ring[stop.ring]! += 1;

    for (const counts of [fields, ring]) {
      const share = counts.reduce((sum, count) => sum + count, 0) / counts.length;
      for (const count of counts) expect(Math.abs(count / share - 1), counts.join()).toBeLessThan(0.02);
    }
    expect(Math.abs(coins / spins / averageOfSpin() - 1)).toBeLessThan(0.02);
  });
});
