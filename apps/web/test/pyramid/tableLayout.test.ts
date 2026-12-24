import { COVERS } from "@domino-poker/core/pyramid";
import { describe, expect, it } from "vitest";

import type { Rect } from "../../lib/classic/tableLayout";
import { computerPlaces, phonePlaces, type PhonePlaces } from "../../lib/pyramid/tableLayout";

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

describe("the pyramid's places on an upright phone", () => {
  const PHONES = [[390, 844], [390, 664], [360, 640]] as const;
  const pocketsAndButtons = PHONES.flatMap(([width, height]) => ([1, 2, 3] as const).flatMap((pockets) => [true, false].map((isPractice) => ({ width, height, pockets, isPractice }))));

  it.each(pocketsAndButtons)("keeps everything in the window and apart at $width x $height, with $pockets pockets, practice $isPractice", ({ width, height, pockets, isPractice }) => {
    const { tiles, title, help, leave, figures, sum, undo, startOver, newPyramid, ...rest } = phonePlaces(pockets, isPractice, width, height);
    expect(rest.pockets).toHaveLength(pockets);
    expect(newPyramid !== null).toBe(isPractice);
    const parts = [...rest.pockets, title, help, leave, figures, sum, undo, startOver, ...(newPyramid === null ? [] : [newPyramid])];
    for (const part of [...tiles, ...parts]) {
      expect(part.x >= 0 && part.y >= 0 && part.x + part.w <= width && part.y + part.h <= height).toBe(true);
    }
    parts.forEach((part, nth) => {
      expect([...tiles, ...parts.slice(nth + 1)].filter((other) => !apart(part, other))).toEqual([]);
    });
  });

  it.each([
    [390, 844, 50],
    [390, 664, 42],
    [360, 640, 40]
  ])("stands the tiles upright and wide enough for a finger at %i x %i", (width, height, wide) => {
    const { tiles, pockets } = phonePlaces(2, false, width, height);
    for (const { w, h } of [...tiles, ...pockets]) {
      expect(w).toBeGreaterThanOrEqual(wide);
      expect(w).toBeLessThan(wide + 1);
      expect(h).toBe(2 * w);
    }
  });

  it("lays two tiles over the lower edge of each, and over no pip", () => {
    const { tiles } = phonePlaces(2, false, 390, 664);
    COVERS.forEach((above, at) => {
      const tile = tiles[at]!;
      expect(tiles.flatMap((other, position) => (position > at && !apart(tile, other) ? [position] : []))).toEqual(above);
      for (const position of above) {
        expect(tile.y + tile.h - tiles[position]!.y).toBeLessThan(0.22 * tile.w);
      }
    });
  });

  it("puts the third pocket under the first", () => {
    const [first, second, third] = phonePlaces(3, false, 390, 844).pockets;
    expect(second).toEqual({ ...first!, x: first!.x + 56 });
    expect(third).toEqual({ ...first!, y: first!.y + 108 });
  });

  it("puts the buttons in a row about the middle", () => {
    const day = phonePlaces(2, false, 390, 844);
    expect([day.undo, day.startOver]).toEqual([74, 198].map((x) => ({ x, y: 786, w: 118, h: 46 })));
    const practice = phonePlaces(2, true, 390, 844);
    expect([practice.undo, practice.startOver, practice.newPyramid]).toEqual([12, 136, 260].map((x) => ({ x, y: 786, w: 118, h: 46 })));
  });

  it("keeps the words readable on a low phone, and larger only where there is room", () => {
    expect(phonePlaces(2, false, 390, 844)).toMatchObject({ k: 1, corner: 1, buttons: 1 });
    // All else is a fifth smaller there.
    const low = phonePlaces(2, false, 390, 664);
    expect(low.k).toBeLessThan(0.8);
    expect(low.corner).toBeGreaterThan(0.95);
    expect(low.buttons).toBeGreaterThan(0.95);
    // Two lines of a long word's button, as in German.
    expect(low.undo.h).toBe(40);
    expect(low.undo.y + low.undo.h).toBeCloseTo(664 - 12 * low.k);
    expect(phonePlaces(2, false, 320, 568).corner).toBeLessThan(0.9);
    expect(phonePlaces(2, false, 768, 1024)).toMatchObject({ k: 1024 / 844, corner: 1024 / 844, buttons: 1024 / 844 });
  });

  it("is the same table, larger, on a larger phone; only its two corner buttons keep their size", () => {
    const parts = ({ tiles, pockets, sum, figures, undo, startOver, newPyramid, emblem }: PhonePlaces) => [...tiles, ...pockets, sum, figures, undo, startOver, newPyramid!, emblem];
    const small = phonePlaces(3, true, 390, 844);
    const large = phonePlaces(3, true, 1.2 * 390, 1.2 * 844);
    parts(large).forEach((part, nth) => {
      const { x, y, w, h } = parts(small)[nth]!;
      [part.x, part.y, part.w, part.h].forEach((size, side) => expect(size).toBeCloseTo(1.2 * [x, y, w, h][side]!));
    });
    expect([large.help.w, large.leave.w]).toEqual([44, 44]);
  });

  it("makes the words and the buttons smaller where a narrow phone has no room for them", () => {
    const { k, corner, sum } = phonePlaces(2, false, 360, 800);
    expect(k).toBe(360 / 390);
    expect(corner).toBeLessThan(1);
    expect(corner).toBeCloseTo(sum.w / 122);
    // The three buttons fill the row, from edge to edge.
    const { undo, newPyramid } = phonePlaces(2, true, 360, 800);
    expect([undo.x, newPyramid!.x + newPyramid!.w]).toEqual([expect.closeTo(10 * k), expect.closeTo(360 - 10 * k)]);
  });

  it("puts the emblem behind the middle of the tiles", () => {
    const { tiles, emblem } = phonePlaces(2, false, 390, 844);
    expect(emblem).toMatchObject({ x: 65, w: 260, h: 260 });
    expect(emblem.y + 130).toBeCloseTo((tiles[0]!.y + tiles[27]!.y + tiles[27]!.h) / 2);
  });
});
