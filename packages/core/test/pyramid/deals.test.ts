import { describe, expect, it } from "vitest";
import { dayDeal, dealFrom, LEVELS, makeDeal, type Level } from "../../src/pyramid";
import golden from "./golden.json";
import { dealOf, playSolution } from "./helpers";

describe("dealFrom", () => {
  it.each(golden.solves)("$seed lays the tiles of the golden deal", ({ seed, deal }) => {
    expect(dealFrom(seed)).toEqual(dealOf(deal));
  });
});

describe("dayDeal", () => {
  it.each(golden.makers)("$daySeed takes try $attempt, par $par", ({ daySeed, attempt, deal, par }) => {
    expect(dayDeal(daySeed)).toEqual({ deal: dealOf(deal), par });
    expect(dayDeal(daySeed).deal).toEqual(dealFrom(`${daySeed}:${attempt}`));
  });
});

describe("makeDeal", () => {
  it("has three pockets on easy, two on normal and one on hard", () => {
    expect(LEVELS).toEqual({ easy: 3, normal: 2, hard: 1 });
  });

  it("takes the par it is asked for, both ends included", () => {
    expect(makeDeal("range", 2, 7, 7).par).toBe(7);
  });

  // Practice makes its deals in the browser: 300 have to fit in the 5 seconds a test has.
  it.each(Object.keys(LEVELS) as Level[])("makes 300 deals for %s, and all can be cleared", (level) => {
    const pockets = LEVELS[level];
    for (let game = 0; game < 300; game += 1) {
      const { deal, par } = makeDeal(`${level}-${game}`, pockets);
      expect(playSolution(deal, pockets)).toEqual({ par, status: "cleared", parks: par, error: null });
    }
  });
});
