import { describe, expect, it } from "vitest";

import type { PlacedTile } from "@domino-poker/core/classic";

import { layoutLine, type LineBox, type LineLayout, type Spot, type TileSpot } from "../../lib/classic/layoutLine";
import { fullLine, grown, playedLines, type GrowingLine } from "./lines";

/**
 * The line on the table snakes across the whole centre: the round's first tile stays
 * where it was put, the right end grows right and turns down, the left end grows left
 * and turns up, and when the line no longer fits every tile gets smaller, down to the
 * smallest size, never past the box.
 */

const WIDE: LineBox = { x0: 260, y0: 290, x1: 1085, y1: 765, maxTile: 53, minTile: 21 };
const NARROW: LineBox = { x0: 12, y0: 170, x1: 308, y1: 410, maxTile: 32, minTile: 11 };
const TALL: LineBox = { x0: 10, y0: 200, x1: 380, y1: 600, maxTile: 32, minTile: 12 };
const BOXES = { WIDE, NARROW, TALL };

const t = (left: number, right: number) => ({ left, right }) as PlacedTile;

/** A spot's rectangle: a lying tile is two tiles wide and one high, a standing one the other way. */
function rect(spot: Spot, u: number) {
  const w = spot.lying ? 2 * u : u;
  const h = spot.lying ? u : 2 * u;
  return { x0: spot.cx - w / 2, y0: spot.cy - h / 2, x1: spot.cx + w / 2, y1: spot.cy + h / 2 };
}

/** Where each half of a tile is, and which number it shows. */
function halves(spot: TileSpot, u: number) {
  const dx = spot.lying ? u / 2 : 0;
  const dy = spot.lying ? 0 : u / 2;
  return [
    { x: spot.cx - dx, y: spot.cy - dy, pip: spot.first },
    { x: spot.cx + dx, y: spot.cy + dy, pip: spot.second }
  ];
}

/** The two halves, one of each tile, that are nearest each other: where the tiles meet. */
function meeting(a: TileSpot, b: TileSpot, u: number) {
  let best = { distance: Infinity, a: halves(a, u)[0]!, b: halves(b, u)[0]! };
  for (const ha of halves(a, u)) {
    for (const hb of halves(b, u)) {
      const distance = Math.hypot(ha.x - hb.x, ha.y - hb.y);
      if (distance < best.distance) best = { distance, a: ha, b: hb };
    }
  }
  return best;
}

function spotsOf(layout: LineLayout): Spot[] {
  return layout.ends === null ? [...layout.spots] : [...layout.spots, layout.ends.left, layout.ends.right];
}

function inside(layout: LineLayout, box: LineBox): boolean {
  const eps = 1e-6;
  return spotsOf(layout).every((spot) => {
    const r = rect(spot, layout.tile);
    return r.x0 >= box.x0 - eps && r.x1 <= box.x1 + eps && r.y0 >= box.y0 - eps && r.y1 <= box.y1 + eps;
  });
}

function overlapping(layout: LineLayout): string[] {
  const rects = spotsOf(layout).map((spot) => rect(spot, layout.tile));
  const found: string[] = [];
  rects.forEach((a, i) =>
    rects.slice(i + 1).forEach((b, j) => {
      const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (w > 1e-6 && h > 1e-6) found.push(`${i}×${i + j + 1}`);
    })
  );
  return found;
}

const LINES: readonly GrowingLine[] = [
  ...playedLines("layout-a", 6),
  ...playedLines("layout-b", 6),
  ...playedLines("layout-c", 6),
  grown(fullLine(), 0),
  grown(fullLine(), 27),
  grown(fullLine(), 13)
];

describe("layoutLine: the line snakes across the centre of the table", () => {
  it("has nothing to draw before the round's first tile", () => {
    const layout = layoutLine([], 0, WIDE);
    expect(layout).toEqual({ tile: 53, spots: [], ends: null });
  });

  it("puts the first tile in the middle of the box at the largest size, lying, and its ends beside it", () => {
    const layout = layoutLine([t(2, 5)], 0, WIDE);
    expect(layout.tile).toBe(53);
    expect(layout.spots).toEqual([{ cx: 672.5, cy: 527.5, lying: true, first: 2, second: 5 }]);
    const { left, right } = layout.ends!;
    expect(left.cy).toBe(527.5);
    expect(right.cy).toBe(527.5);
    expect(left.cx).toBeLessThan(672.5 - 2 * 53);
    expect(right.cx).toBeGreaterThan(672.5 + 2 * 53);
    expect(left.lying && right.lying).toBe(true);
  });

  it("stands a double across the line, and the line goes on beside it", () => {
    const layout = layoutLine([t(3, 6), t(6, 6), t(6, 1)], 1, WIDE);
    const [before, double, after] = layout.spots;
    expect(double).toMatchObject({ cx: 672.5, cy: 527.5, lying: false, first: 6, second: 6 });
    expect(before).toMatchObject({ lying: true, cy: 527.5 });
    expect(after).toMatchObject({ lying: true, cy: 527.5 });
    expect(before!.cx).toBeLessThan(672.5);
    expect(after!.cx).toBeGreaterThan(672.5);
  });

  it("says of each spot whose tile lies there, and nothing where the line does not", () => {
    const line = [t(1, 2), { ...t(2, 5), seat: 3 as const }, { ...t(5, 5), seat: 0 as const }, t(5, 6), { ...t(6, 3), seat: 1 as const }];
    expect(layoutLine(line, 2, WIDE).spots.map((spot) => spot.seat)).toEqual([undefined, 3, 0, undefined, 1]);
  });

  it("reads correctly: where two tiles meet, they show the same number, and each end slot touches its end", () => {
    for (const line of LINES) {
      for (const step of line.steps) {
        const layout = layoutLine(step.tiles, step.first, WIDE);
        const { spots } = layout;
        for (let i = 0; i + 1 < spots.length; i++) {
          const met = meeting(spots[i]!, spots[i + 1]!, layout.tile);
          expect(met.a.pip).toBe(step.tiles[i]!.right);
          expect(met.b.pip).toBe(step.tiles[i + 1]!.left);
          expect(met.distance).toBeLessThanOrEqual(1.5 * layout.tile);
        }
        const ends = layout.ends!;
        const slot = (spot: Spot): TileSpot => ({ ...spot, first: 0, second: 0 });
        expect(meeting(slot(ends.left), spots[0]!, layout.tile).distance).toBeLessThanOrEqual(1.5 * layout.tile);
        expect(meeting(spots[spots.length - 1]!, slot(ends.right), layout.tile).distance).toBeLessThanOrEqual(1.5 * layout.tile);
      }
    }
  });

  for (const [name, box] of Object.entries(BOXES)) {
    it(`keeps every tile and end slot inside the ${name} box, with nothing overlapping`, () => {
      for (const line of LINES) {
        for (const step of line.steps) {
          const layout = layoutLine(step.tiles, step.first, box);
          expect(inside(layout, box), `${step.tiles.length} tiles`).toBe(true);
          expect(overlapping(layout), `${step.tiles.length} tiles`).toEqual([]);
        }
      }
    });

    it(`never moves the round's first tile and never makes the tiles bigger as the line grows (${name})`, () => {
      const cx = (box.x0 + box.x1) / 2;
      const cy = (box.y0 + box.y1) / 2;
      for (const line of LINES) {
        let size = box.maxTile;
        for (const step of line.steps) {
          const layout = layoutLine(step.tiles, step.first, box);
          expect(layout.spots[step.first]).toMatchObject({ cx, cy });
          expect(layout.tile).toBeLessThanOrEqual(size);
          size = layout.tile;
        }
      }
    });
  }

  it("turns the right end down and the left end up when a row is full", () => {
    const tiles = fullLine();
    const layout = layoutLine(tiles, 13, WIDE);
    const anchor = layout.spots[13]!;
    expect(Math.max(...layout.spots.slice(14).map((s) => s.cy))).toBeGreaterThan(anchor.cy);
    expect(Math.min(...layout.spots.slice(0, 13).map((s) => s.cy))).toBeLessThan(anchor.cy);
    expect(layout.spots.slice(14).every((s) => s.cy >= anchor.cy)).toBe(true);
    expect(layout.spots.slice(0, 13).every((s) => s.cy <= anchor.cy)).toBe(true);
  });

  it("keeps the largest size while the line fits, and shrinks the tiles only when it does not", () => {
    expect(layoutLine(fullLine().slice(10, 15), 2, WIDE).tile).toBe(53);
    const full = layoutLine(fullLine(), 0, WIDE);
    expect(full.tile).toBeLessThan(53);
    expect(full.tile).toBeGreaterThanOrEqual(WIDE.minTile);
  });

  it("shrinks to the smallest size and then stops: a line that fits only at it is drawn at it", () => {
    // One tile and its two end slots in a row: 6 tiles wide and two gaps; at size 20 exactly that.
    const box: LineBox = { x0: 0, y0: 0, x1: 6 * 20 + 2 * 2, y1: 20, maxTile: 32, minTile: 20 };
    expect(layoutLine([t(1, 2)], 0, box).tile).toBe(20);
  });

  it("goes below the smallest size only in a box too small for the whole set, and still stays inside", () => {
    const tiny: LineBox = { x0: 0, y0: 0, x1: 160, y1: 120, maxTile: 20, minTile: 10 };
    const layout = layoutLine(fullLine(), 0, tiny);
    expect(layout.tile).toBeLessThan(10);
    expect(inside(layout, tiny)).toBe(true);
  });

  it("tries no tile smaller than 1: a box with no room keeps a tile of that size", () => {
    const flat: LineBox = { x0: 0, y0: 0, x1: 100, y1: 0, maxTile: 1, minTile: 1 };
    expect(layoutLine([t(1, 2)], 0, flat).tile).toBe(1);
  });

  it("stands each corner tile right under (over) the last half of the row's last tile, and lays the next row's first tile beside it", () => {
    for (const box of Object.values(BOXES)) {
      for (const first of [0, 13, 27]) {
        const { tile, spots } = layoutLine(fullLine(), first, box);
        const corners = spots
          .map((spot, i) => ({ spot, i }))
          .filter(({ spot, i }) => !spot.lying && spot.first !== spot.second && i !== first);
        expect(corners.length).toBeGreaterThan(0);
        for (const { spot, i } of corners) {
          // The row's last tile is on the side toward the first tile; the next row's first on the other.
          const before = spots[i < first ? i + 1 : i - 1]!;
          const after = spots[i < first ? i - 1 : i + 1];
          expect(Math.abs(spot.cx - before.cx)).toBeCloseTo(tile / 2);
          if (after !== undefined) expect(Math.abs(after.cx - spot.cx)).toBeCloseTo(tile / 2);
        }
      }
    }
  });

  it("gives up shrinking in a box with no room at all, rather than looping", () => {
    const flat: LineBox = { x0: 0, y0: 0, x1: 100, y1: 0, maxTile: 20, minTile: 10 };
    const layout = layoutLine([t(1, 2)], 0, flat);
    expect(layout.tile).toBeGreaterThan(0);
    expect(layout.tile).toBeLessThanOrEqual(1);
  });
});
