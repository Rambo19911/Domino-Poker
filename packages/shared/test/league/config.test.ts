import { tileLabel, TRUMPS } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { league } from "../../src/index.js";

const { LEAGUE_CONFIG, LEAGUE_LEVELS, RATING_CONFIG } = league;

describe("the levels of the league", () => {
  // Level, tile, points in a week to go up, points below which one falls.
  it.each([
    [1, "2-2", 150, null],
    [2, "6-6", 300, null],
    [3, "1-0", 450, 150],
    [4, "1-2", 600, 300],
    [5, "1-3", 700, 450],
    [6, "1-4", 800, 550],
    [7, "1-5", 900, 650],
    [8, "1-6", 1_000, 750],
    [9, "1-1", 1_050, 800],
    [10, "0-0", null, 850]
  ])("level %i is %s: up from %s, down below %s", (level, tile, up, down) => {
    expect(LEAGUE_LEVELS[level - 1]).toEqual({ tile, up, down });
  });

  it("are ten, and from the third on they are the trumps from the weakest to the strongest", () => {
    expect(LEAGUE_LEVELS).toHaveLength(10);
    expect(LEAGUE_LEVELS.slice(2).map((level) => level.tile)).toEqual(TRUMPS.map(tileLabel).reverse());
  });

  it("never let the same week lift and drop somebody, and each asks for more than the one before", () => {
    for (const { up, down } of LEAGUE_LEVELS) expect(down ?? 0).toBeLessThan(up ?? Infinity);
    const ups = LEAGUE_LEVELS.flatMap(({ up }) => up ?? []);
    const downs = LEAGUE_LEVELS.flatMap(({ down }) => down ?? []);
    for (const thresholds of [ups, downs]) expect(thresholds).toEqual([...new Set(thresholds)].sort((a, b) => a - b));
  });
});

describe("the league's other numbers", () => {
  it("are those of its rules", () => {
    expect(LEAGUE_CONFIG).toEqual({
      rounds: 7,
      bots: 3,
      base: 135,
      serverBotBase: 100,
      epicFrom: 6,
      groupSize: 25,
      joinBelow: 10,
      joinAcrossBelow: 4,
      limitedFrom: 20,
      bestUp: 5,
      absenceFalls: 2,
      prizeDays: 5
    });
  });

  it("move a rating that starts at 1,000 by at most 40 a week", () => {
    expect(RATING_CONFIG).toEqual({ start: 1_000, weekLimit: 40, leagueFactor: 40, gameFactor: 4, scale: 400 });
  });
});
