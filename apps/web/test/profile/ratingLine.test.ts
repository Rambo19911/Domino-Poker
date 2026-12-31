import { describe, expect, it } from "vitest";

import { ratingLine } from "../../lib/profile/ratingLine";

const MONDAY = Date.UTC(2026, 9, 5);
/** `nr`: how many weeks after the first of the twelve. */
const week = (nr: number, rating: number) => ({ week: new Date(MONDAY + nr * 7 * 86_400_000).toISOString().slice(0, 10).replaceAll("-", ""), rating });

describe("the line of a rating", () => {
  it("runs from one end to the other over twelve weeks, the highest at the top and the lowest at the foot", () => {
    const { runs, holes } = ratingLine(Array.from({ length: 12 }, (_, nr) => week(nr, 1000 + nr * 10)));
    expect(holes).toEqual([]);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toHaveLength(12);
    expect(runs[0]![0]).toEqual({ x: 0, y: 0 });
    expect(runs[0]!.at(-1)).toEqual({ x: 1, y: 1 });
    expect(runs[0]![1]!.x).toBeCloseTo(1 / 11);
  });

  it("is one point at the end after one week, half way up", () => {
    expect(ratingLine([week(3, 1016)])).toEqual({ runs: [[{ x: 1, y: 0.5 }]], holes: [] });
  });

  it("breaks where a week was not played, and a week on its own stays a point", () => {
    const { runs, holes } = ratingLine([week(0, 1000), week(1, 1010), week(4, 1080), week(6, 1040), week(7, 1050)]);
    expect(runs.map((run) => run.length)).toEqual([2, 1, 2]);
    expect(holes.map(([from, to]) => [from, to])).toEqual([[runs[0]![1], runs[1]![0]], [runs[1]![0], runs[2]![0]]]);
    // The weeks not played keep their width.
    expect(holes[0]![1].x - holes[0]![0].x).toBeCloseTo(3 / 11);
  });

  it("breaks right after its first week too", () => {
    const { runs, holes } = ratingLine([week(0, 1000), week(5, 1080)]);
    expect(runs.map((run) => run.length)).toEqual([1, 1]);
    expect(holes).toEqual([[runs[0]![0], runs[1]![0]]]);
  });

  it("does not make a mountain of a few points: the whole height is at least what a week can move", () => {
    const [run] = ratingLine([week(0, 1000), week(1, 1004)]).runs;
    expect(run![0]!.y).toBeCloseTo(0.45);
    expect(run![1]!.y).toBeCloseTo(0.55);
  });

  it("counts the weeks over the end of a year", () => {
    const { runs, holes } = ratingLine([{ week: "20261228", rating: 1000 }, { week: "20270104", rating: 1020 }]);
    expect([runs.length, holes.length]).toEqual([1, 0]);
  });
});
