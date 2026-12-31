import { describe, expect, it } from "vitest";

import { meanOf, rankWeek } from "../../src/analyst/weekRanking.js";
import type { WeekTotal } from "../../src/storage/VerdictStore.js";

/** `each`: points lost a round. */
const played = (userId: string, rounds: number, each: number): WeekTotal => ({ userId, rounds, lost: rounds * each });
const order = (totals: readonly WeekTotal[], mean: number): string[] => rankWeek(totals, mean).map(({ userId }) => userId);

describe("the order of a week", () => {
  it("a long good week stands before a short lucky one", () => {
    const [first, second] = rankWeek([played("short", 35, 5), played("long", 100, 5.5)], 8);
    expect(first).toEqual({ userId: "long", rounds: 100, lost: 550, place: 1, score: (550 + 20 * 8) / 120 });
    expect(second).toEqual({ userId: "short", rounds: 35, lost: 175, place: 2, score: (175 + 20 * 8) / 55 });
  });

  it("who lost fewest a round is first, however much was lost in all", () => {
    expect(order([played("c", 60, 9), played("a", 200, 4), played("b", 60, 6)], 8)).toEqual(["a", "b", "c"]);
  });

  it("takes who has 35 rounds, and not who has 34, however well they play", () => {
    expect(order([played("almost", 34, 0), played("just", 35, 12)], 8)).toEqual(["just"]);
  });

  it("puts more rounds first among equals, and is the same whatever order they come in", () => {
    const equals = [played("b", 40, 8), played("a", 40, 8), played("most", 90, 8)];
    expect(order(equals, 8)).toEqual(["most", "a", "b"]);
    expect(order([...equals].reverse(), 8)).toEqual(["most", "a", "b"]);
    expect(rankWeek(equals, 8).map(({ place }) => place)).toEqual([1, 2, 3]);
  });

  it("is right for one player, and for none", () => {
    expect(rankWeek([played("only", 49, 6)], 8)).toMatchObject([{ userId: "only", place: 1 }]);
    expect(rankWeek([], 8)).toEqual([]);
  });

  it("leaves what it was given as it was", () => {
    const totals = [played("b", 40, 9), played("a", 40, 3)];
    rankWeek(totals, 8);
    expect(totals.map(({ userId }) => userId)).toEqual(["b", "a"]);
  });
});

describe("the mean of everybody", () => {
  const before = [played("x", 180, 4), played("y", 20, 12)];

  it("is that of the week itself from 200 rounds on, those of who has no place too", () => {
    expect(meanOf([played("a", 190, 5), played("b", 10, 9)], before)).toBe((950 + 90) / 200);
  });

  it("is that of the week before until then, a round of anybody weighing the same", () => {
    expect(meanOf([played("a", 199, 5)], before)).toBe((720 + 240) / 200);
    expect(meanOf([], before)).toBe(4.8);
  });

  it("is 8 when neither had rounds enough: three bad ones of last week weigh on nobody", () => {
    expect(meanOf([played("a", 199, 5)], [played("x", 3, 40)])).toBe(8);
    expect(meanOf([], [played("x", 199, 4)])).toBe(8);
    expect(meanOf([played("a", 199, 5)], [])).toBe(8);
    expect(meanOf([], [])).toBe(8);
  });
});
