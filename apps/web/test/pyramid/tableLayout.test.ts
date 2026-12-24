import { COVERS } from "@domino-poker/core/pyramid";
import { describe, expect, it } from "vitest";

import type { Rect } from "../../lib/classic/tableLayout";
import { computerPlaces } from "../../lib/pyramid/tableLayout";

const apart = (a: Rect, b: Rect): boolean => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

describe("the pyramid's places on a computer", () => {
  const places = computerPlaces(2);

  it("lays the 28 tiles in seven rows about one middle", () => {
    expect(places.tiles).toHaveLength(28);
    expect(places.tiles[0]).toEqual({ x: 624, y: 96, w: 192, h: 96 });
    expect(places.tiles[21]!.x).toBe(30);
    expect(places.tiles[27]!.x + 192).toBe(1410);
    expect(places.tiles[27]!.y).toBeCloseTo(574.08);
  });

  it("puts the emblem behind their middle", () => {
    expect(places.emblem).toEqual({ x: 490, y: 160, w: 460, h: 460 });
  });

  it("lays two tiles over the lower edge of each, one on either side, and over no pip", () => {
    // The lowest pips end 0.22 of a tile's short side above its edge.
    const free = 0.22 * 96;
    COVERS.forEach((above, at) => {
      const tile = places.tiles[at]!;
      const touching = places.tiles.flatMap((other, position) => (position > at && !apart(tile, other) ? [position] : []));
      expect(touching).toEqual(above);
      for (const position of above) {
        expect(tile.y + tile.h - places.tiles[position]!.y).toBeLessThan(free);
      }
    });
  });

  it.each([
    [1, [624]],
    [2, [516, 732]],
    [3, [408, 624, 840]]
  ] as const)("centres %i pockets under the pyramid", (count, lefts) => {
    const { pockets, pocketsWord } = computerPlaces(count);
    expect(pockets.map(({ x }) => x)).toEqual(lefts);
    expect(pockets.every(({ y, w, h }) => y === 846 && w === 192 && h === 96)).toBe(true);
    expect(pocketsWord).toMatchObject({ x: lefts[0], w: count * 216 - 24 });
  });

  it.each([1, 2, 3] as const)("keeps everything on the stage and apart, with %i pockets", (count) => {
    const { tiles, pockets, pocketsWord, sum, undo, startOver, me, panel } = computerPlaces(count);
    // The panel's height is its content's: here it is as high as the stage lets it be.
    const parts = [...pockets, pocketsWord, sum, undo, startOver, me, { ...panel, h: 1080 - panel.y }];
    for (const part of [...tiles, ...parts]) {
      expect(part.x >= 0 && part.y >= 0 && part.x + part.w <= 1920 && part.y + part.h <= 1080).toBe(true);
    }
    parts.forEach((part, nth) => {
      expect([...tiles, ...parts.slice(nth + 1)].filter((other) => !apart(part, other))).toEqual([]);
    });
  });
});
