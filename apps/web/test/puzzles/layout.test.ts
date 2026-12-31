import { describe, expect, it } from "vitest";

import { columnsOf, doneColumns, highOf, numbersAt, onColumn, onPlate, STAGES, trickSpots, type Spot, type Stage } from "../../lib/puzzles/layout";

const stages = Object.entries(STAGES) as [string, Stage][];
const COUNTS = [2, 3, 4, 5, 6, 7];

const sides = ({ x, y, w }: Spot) => ({ left: x - w / 2, right: x + w / 2, top: y - highOf(w), bottom: y });
function overlap(one: Spot, other: Spot): boolean {
  const [a, b] = [sides(one), sides(other)];
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
const pairs = <T>(all: readonly T[]): [T, T][] => all.flatMap((one, nth) => all.slice(nth + 1).map((other): [T, T] => [one, other]));
/** Every hand of so many tiles, by which of them may be played. */
const hands = (count: number): boolean[][] => Array.from({ length: 2 ** count }, (_none, bits) => Array.from({ length: count }, (_tile, nth) => (bits & (1 << nth)) !== 0)).filter((hand) => hand.includes(true));

describe.each(stages)("the %s stage", (_name, stage) => {
  it("lays every hand of two to seven tiles side by side, under the names of the players", () => {
    const trick = trickSpots(4, stage.trick, stage);
    for (const hand of COUNTS.flatMap(hands)) {
      const spots = stage.handSpots(hand);
      expect(spots).toHaveLength(hand.length);
      expect(pairs(spots).filter(([one, other]) => overlap(one, other)), String(hand)).toEqual([]);
      const names = trick[0]!.y + stage.trick.names;
      expect(Math.min(...spots.map((spot) => sides(spot).top)), String(hand)).toBeGreaterThan(names);
      for (const spot of spots.filter((_spot, nth) => hand[nth])) {
        const numbers = numbersAt(spot, stage);
        expect(numbers.y).toBeGreaterThanOrEqual(names);
        // They hang on their tile, on its upper half.
        expect(numbers.y + 44).toBeGreaterThan(sides(spot).top);
        expect(numbers.y + 44).toBeLessThan(sides(spot).top + highOf(spot.w) / 2);
      }
    }
  });

  it("keeps the order of the hand from left to right where all of it may be played", () => {
    const inRows = pairs(stage.handSpots([true, true, true, true, true, true, true])).filter(([one, other]) => one.y === other.y);
    expect(inRows.length).toBeGreaterThan(0);
    expect(inRows.filter(([one, other]) => one.x >= other.x)).toEqual([]);
  });

  it("keeps a hand of seven large enough to be read and pressed", () => {
    for (const { w } of stage.handSpots([true, true, true, true, true, true, true])) expect(w).toBeGreaterThan(50);
  });

  it("lifts eight tiles and more beside each other", () => {
    const columns = columnsOf([33, 37, 47, 28, 33, 33, 36, 34], stage);
    expect(pairs(columns.map((column) => onColumn(column, true, stage))).filter(([one, other]) => overlap(one, other))).toEqual([]);
    for (const [one, other] of pairs(columns)) expect(Math.abs(one.x - other.x)).toBeGreaterThan(one.w);
  });

  it.each([
    ["all bring points", [7, 7, 34]],
    ["some cost points", [-0.3, 5.5, -3.8, -2.6]],
    ["all cost points", [-8, -4, -2]],
    ["none brings any", [0, -5]]
  ])("lifts them by their points: %s", (_what, points) => {
    const { low, high } = stage.answer;
    const lifts = columnsOf(points, stage).map((column) => column.high);
    const byPoints = [...points.keys()].sort((one, other) => points[one]! - points[other]!);
    expect(byPoints.map((nth) => lifts[nth]!)).toEqual([...lifts].sort((one, other) => one - other));
    expect(lifts[byPoints.at(-1)!]).toBeCloseTo(high);
    expect(Math.min(...lifts)).toBeGreaterThanOrEqual(low);
    // The best one's tile stays under the trick, which is small by then.
    expect(sides(onColumn(columnsOf(points, stage)[byPoints.at(-1)!]!, true, stage)).top).toBeGreaterThan(stage.told.y);
  });

  it("have the best tiles of a finished day beside each other, the middle one higher", () => {
    const columns = doneColumns(3, stage);
    for (const [one, other] of pairs(columns)) expect(Math.abs(one.x - other.x)).toBeGreaterThan(one.w);
    expect(columns[1]!.x).toBe(stage.w / 2);
    expect([columns[1]!.high > columns[0]!.high, columns[2]!.high]).toEqual([true, columns[0]!.high]);
    for (const { left, right, top } of columns.map((column) => sides({ x: column.x, y: stage.shelf - onPlate(column), w: stage.done.tile }))) expect([left > 0, right < stage.w, top > stage.told.y]).toEqual([true, true, true]);
  });

  it("tells how much, not only which is more", () => {
    const { low, high } = stage.answer;
    expect(columnsOf([10, 20, 40], stage).map((column) => (column.high - low) / (high - low))).toEqual([0.25, 0.5, 1].map((part) => expect.closeTo(part)));
  });
});
