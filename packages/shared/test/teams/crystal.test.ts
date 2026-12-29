import { describe, expect, it } from "vitest";

import { CRYSTAL_LEVELS, CRYSTAL_PRICE, crystalIncome, crystalLevel, crystalPart, FIRST_BONUS_LEVEL, keeperCoins, TEAM_CONFIG } from "../../src/index.js";

/** What the crystal pays a day with 1, 5 and 10 active members. */
const incomes = (level: number): readonly number[] => [1, 5, 10].map((active) => crystalIncome(level, active));
const toThousands = (coins: number): number => Math.round(coins / 1_000) * 1_000;

describe("the crystal's levels", () => {
  // Level, 1 active, 5 active, 10 active, days on which the team has to have played.
  it.each([
    [1, 4_600, 7_000, 10_000, 0],
    [2, 11_500, 17_500, 25_000, 3],
    [3, 20_700, 31_500, 45_000, 7],
    [4, 32_200, 49_000, 70_000, 14],
    [5, 46_000, 70_000, 100_000, 21],
    [6, 62_100, 94_500, 135_000, 30],
    [7, 80_500, 122_500, 175_000, 45],
    [8, 101_200, 154_000, 220_000, 60],
    [9, 124_200, 189_000, 270_000, 75],
    [10, 149_500, 227_500, 325_000, 90]
  ])("level %i pays %i, %i and %i a day and asks for %i played days", (level, one, five, ten, days) => {
    expect(incomes(level)).toEqual([one, five, ten]);
    expect(CRYSTAL_LEVELS[level - 1]?.days).toBe(days);
  });

  // With 1 and 5 active the plan's table is rounded to thousands from here on; what is paid is not.
  it.each([
    [11, 179_000, 273_000, 390_000],
    [12, 212_000, 322_000, 460_000],
    [13, 244_000, 371_000, 530_000],
    [14, 276_000, 420_000, 600_000],
    [15, 308_000, 469_000, 670_000],
    [16, 340_000, 518_000, 740_000],
    [17, 370_000, 564_000, 805_000],
    [18, 400_000, 609_000, 870_000],
    [19, 430_000, 655_000, 935_000],
    [20, 460_000, 700_000, 1_000_000]
  ])("level %i pays about %i, %i and %i a day and asks for no more days", (level, one, five, ten) => {
    expect([toThousands(crystalIncome(level, 1)), toThousands(crystalIncome(level, 5))]).toEqual([one, five]);
    expect(crystalIncome(level, 10)).toBe(ten);
    expect(CRYSTAL_LEVELS[level - 1]?.days).toBe(90);
  });

  it("pay no more from the first bonus on, and each of the ten opens one", () => {
    expect(FIRST_BONUS_LEVEL).toBe(21);
    expect(CRYSTAL_LEVELS.slice(FIRST_BONUS_LEVEL - 1).map(({ income, days }) => [income, days])).toEqual(
      Array.from({ length: 10 }, () => [1_000_000, 90])
    );
  });
});

describe("a whole crystal", () => {
  it("takes a billion coins, and with them and the days it has its last level", () => {
    expect(CRYSTAL_PRICE).toBe(1_000_000_000);
    expect([crystalLevel(CRYSTAL_PRICE - 1, 90), crystalLevel(CRYSTAL_PRICE, 90), crystalLevel(CRYSTAL_PRICE, 89)]).toEqual([CRYSTAL_LEVELS.length - 1, CRYSTAL_LEVELS.length, 9]);
  });
});

describe("a trophy of the crystal", () => {
  it("takes a hundredth of what the crystal has cost up to its level", () => {
    expect([10, 20].map(keeperCoins)).toEqual([960_000, 3_970_000]);
  });
});

describe("the crystal's income of a day", () => {
  it("is worked out to the coin and not from the rounded table", () => {
    expect(crystalIncome(10, 5)).toBe(227_500);
    expect(crystalIncome(20, 7)).toBe(820_000);
    expect(crystalIncome(11, 1)).toBe(179_400);
  });

  it("is nothing on a day nobody played, and nothing without a level", () => {
    for (const level of [1, 10, 30]) expect(crystalIncome(level, 0)).toBe(0);
    expect(crystalIncome(0, TEAM_CONFIG.maxMembers)).toBe(0);
  });

  it("grows with each member who played by the same part, which is what their game has added", () => {
    expect([crystalPart(10), crystalPart(0)]).toEqual([19_500, 0]);
    for (let level = 1; level <= CRYSTAL_LEVELS.length; level += 1) {
      for (let active = 2; active <= TEAM_CONFIG.maxMembers; active += 1) expect(crystalIncome(level, active) - crystalIncome(level, active - 1), `${level}, ${active}`).toBe(crystalPart(level));
    }
  });

  it("is whole coins at every level, and the whole income only with a full team", () => {
    for (const [index, { income }] of CRYSTAL_LEVELS.entries()) {
      const byActive = Array.from({ length: TEAM_CONFIG.maxMembers }, (_, others) => crystalIncome(index + 1, others + 1));
      expect(byActive.every(Number.isSafeInteger)).toBe(true);
      expect(byActive.indexOf(income)).toBe(TEAM_CONFIG.maxMembers - 1);
    }
  });

  it("has no level above the last", () => {
    expect(() => crystalIncome(31, 1)).toThrow(RangeError);
    expect(() => crystalPart(31)).toThrow(RangeError);
  });
});

describe("the level of a crystal", () => {
  // Level, coins it takes in all, days on which the team has to have played.
  it.each([
    [1, 1_000_000, 0],
    [2, 3_000_000, 3],
    [3, 6_000_000, 7],
    [9, 72_000_000, 75],
    [10, 96_000_000, 90],
    [20, 397_000_000, 90],
    [21, 437_000_000, 90],
    [30, 1_000_000_000, 90]
  ])("%i is there with %i coins and %i days, and not with a coin or a day less", (level, coins, days) => {
    expect(crystalLevel(coins, days)).toBe(level);
    expect(crystalLevel(coins - 1, days)).toBe(level - 1);
    expect(crystalLevel(coins, days - 1)).toBeLessThan(level);
  });

  it("waits for the days when the coins are there, and comes by itself with them", () => {
    const all = 1_000_000_000;
    expect([0, 2, 3, 6, 7, 89, 90, 400].map((days) => crystalLevel(all, days))).toEqual([1, 1, 2, 2, 3, 9, 30, 30]);
  });

  it("is none without coins, however long the team has played", () => {
    expect(crystalLevel(0, 1_000)).toBe(0);
    expect(crystalLevel(999_999, 1_000)).toBe(0);
  });
});
