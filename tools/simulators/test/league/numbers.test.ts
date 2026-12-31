import { describe, expect, it } from "vitest";

import { errorOf, mean, median, swingOf } from "../../src/league/numbers";

describe("the numbers of a table", () => {
  it("are those of a sample", () => {
    expect(mean([2, 4, 9])).toBe(5);
    expect(swingOf([2, 4, 9])).toBeCloseTo(Math.sqrt(13), 10);
    expect(errorOf([2, 4, 9])).toBeCloseTo(Math.sqrt(13 / 3), 10);
  });

  it("name the value by which half are there, also when the others never come", () => {
    expect(median([30, 4, 100])).toBe(30);
    expect(median([Infinity, 9, 7, Infinity])).toBe(9);
    expect(median([Infinity, 9, Infinity])).toBe(Infinity);
  });
});
