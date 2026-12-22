import { describe, expect, it } from "vitest";

import { releaseOf, throwPath } from "../../lib/effects/crumple";
import { wrapLines } from "../../lib/effects/letterPicture";

describe("letting go of a letter", () => {
  it("throws it after a click, opens it after a short hold, and throws it once it is crumpled too far", () => {
    expect(releaseOf(0, 0)).toBe("throw");
    expect(releaseOf(0.5, 0.4)).toBe("open");
    expect(releaseOf(0.9, 0.72)).toBe("throw");
  });

  it("throws the ball up first, and into the bin", () => {
    const [from, bin] = [{ x: 100, y: 200 }, { x: 300, y: 400 }];
    expect(throwPath(from, bin, 0)).toEqual(from);
    expect(throwPath(from, bin, 1)).toEqual(bin);
    expect(throwPath(from, bin, 0.2).y).toBeLessThan(from.y);
  });
});

describe("the words on the letter's picture", () => {
  const measure = (words: string): number => words.length;

  it("break where the page ends and where the writer broke them", () => {
    expect(wrapLines("one two three\nfour", 8, measure)).toEqual(["one two", "three", "four"]);
  });

  it("keep an empty line and a word longer than the page", () => {
    expect(wrapLines("a\n\nextraordinary b", 6, measure)).toEqual(["a", "", "extraordinary", "b"]);
  });
});
