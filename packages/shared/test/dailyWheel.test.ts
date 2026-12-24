import { describe, expect, it } from "vitest";

import {
  averageOfRing,
  averageOfSpin,
  GOLDEN_EVERY,
  PYRAMID_CLEAR_COINS,
  spinCoins,
  TREE_STEPS,
  WHEEL_FIELDS,
  WHEEL_RING,
  WHEEL_SPINS_A_DAY
} from "../src/index.js";

/** The best fruit of the Domino Tree. */
const BEST_FRUIT = Math.max(...TREE_STEPS.map((step) => step.fruit));

describe("what the Daily Wheel pays on average", () => {
  it("is 14,375 on the ring and 3,325 for a spin, new spins counted", () => {
    expect(averageOfRing()).toBe(14_375);
    expect(averageOfSpin()).toBe(3_325);
  });

  it("stays within the day's coins, alone and with the fruit and the pyramid", () => {
    const wheelADay = WHEEL_SPINS_A_DAY * averageOfSpin() + averageOfRing() / GOLDEN_EVERY;
    // From below too: a wheel that pays nothing would also stay within.
    expect(wheelADay).toBeGreaterThan(12_000);
    expect(wheelADay).toBeLessThan(12_100);
    expect(wheelADay + PYRAMID_CLEAR_COINS + BEST_FRUIT).toBeLessThanOrEqual(28_100);
  });
});

describe("what a spin pays", () => {
  it("is the amount painted at the place where the wheel stops, clockwise from the pointer", () => {
    expect(WHEEL_FIELDS.map((_, sector) => spinCoins([{ sector }]))).toEqual([
      0, 1_000, 2_500, 1_200, 1_500, 500, 6_000, 1_000, 3_000, 1_500, 2_000, 2_000
    ]);
    expect(WHEEL_RING.map((_, ring) => spinCoins([{ ring }]))).toEqual([
      50_000, 5_000, 10_000, 5_000, 20_000, 10_000, 5_000, 10_000
    ]);
  });

  it("is all its stops together: the arrows pay and spin again, 0-0 opens the ring", () => {
    const at = (id: string): { sector: number } => ({ sector: WHEEL_FIELDS.findIndex((field) => field.id === id) });
    expect(spinCoins([at("respin"), at("respin"), at("11")])).toBe(7_000);
    expect(spinCoins([at("respin"), at("00"), { ring: 0 }])).toBe(50_500);
  });

  it("is nothing it could guess for a stop that is not on the wheel", () => {
    for (const stop of [{ sector: 12 }, { sector: -1 }, { ring: 8 }]) expect(() => spinCoins([stop])).toThrow(RangeError);
  });
});
