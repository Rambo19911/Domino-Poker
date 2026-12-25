import { describe, expect, it } from "vitest";

import { SEASON_SETS, seasonSet, STORE_CATALOG, WHOLE_SET_OFF_PERCENT, type SeasonId } from "../src/index.js";

const BACK = "back.sapphire-frost";
const FRAME = "frame.sapphire-frost";
const EMBLEM = "emblem.snowflake";
const BANNER = "banner.crystal-palace";
const WINTER = [BACK, FRAME, EMBLEM, BANNER];
const SEASONS: readonly SeasonId[] = ["winter", "spring", "summer", "autumn"];

const missingOf = (owned: readonly string[]): readonly (readonly [string, number])[] =>
  seasonSet("winter", owned).missing.map(({ item, price }) => [item.id, price]);

describe("what is missing of a collection", () => {
  it("is all of it for who has nothing, and all at once is a tenth cheaper", () => {
    expect(seasonSet("winter", [])).toMatchObject({ have: 0, need: 4, oneByOne: 950_000, price: 855_000 });
    expect(missingOf([])).toEqual([[BACK, 225_000], [FRAME, 270_000], [EMBLEM, 225_000], [BANNER, 135_000]]);
    expect(WHOLE_SET_OFF_PERCENT).toBe(10);
  });

  it("is the rest at its full price for who has one", () => {
    expect(seasonSet("winter", [FRAME])).toMatchObject({ have: 1, need: 4, oneByOne: 650_000, price: 650_000 });
    expect(missingOf([FRAME])).toEqual([[BACK, 250_000], [EMBLEM, 250_000], [BANNER, 150_000]]);
  });

  it("is the last one at its full price for who has three", () => {
    expect(seasonSet("winter", [EMBLEM, BACK, FRAME])).toMatchObject({ have: 3, need: 4, oneByOne: 150_000, price: 150_000 });
    expect(missingOf([EMBLEM, BACK, FRAME])).toEqual([[BANNER, 150_000]]);
  });

  it("is nothing for who has all four, and nothing is paid", () => {
    expect(seasonSet("winter", WINTER)).toEqual({ have: 4, need: 4, missing: [], oneByOne: 0, price: 0 });
  });

  it("does not change with goods of another collection", () => {
    expect(seasonSet("winter", ["theme.rain", ...SEASON_SETS.spring])).toEqual(seasonSet("winter", []));
  });
});

describe.each(SEASONS)("the collection of the %s", (season) => {
  const ids = SEASON_SETS[season];

  it("holds every good of its season, and nothing else", () => {
    const sold = STORE_CATALOG.filter((item) => item.season === season).map(({ id }) => id);
    expect([...ids].sort()).toEqual(sold.sort());
  });

  it("holds only goods that are also sold one by one: a set would sell the others all the same", () => {
    for (const { item } of seasonSet(season, []).missing) expect([item.retired, item.hidden, item.requires], item.id).toEqual([undefined, undefined, undefined]);
  });

  it("has prices that a tenth can be taken from without a rest", () => {
    for (const { item } of seasonSet(season, []).missing) expect(item.price % 10, item.id).toBe(0);
  });

  it("costs what its missing goods cost together, however many are owned", () => {
    for (let have = 0; have <= ids.length; have++) {
      const { missing, oneByOne, price } = seasonSet(season, ids.slice(0, have));
      expect(missing.map(({ item }) => item.id)).toEqual(ids.slice(have));
      expect(missing.reduce((sum, good) => sum + good.price, 0)).toBe(price);
      expect(missing.reduce((sum, good) => sum + good.item.price, 0)).toBe(oneByOne);
    }
  });
});
