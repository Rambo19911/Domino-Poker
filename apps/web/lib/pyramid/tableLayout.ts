import type { Pockets } from "@domino-poker/core/pyramid";

import type { Rect } from "../classic/tableLayout";

/** Where everything stands at the pyramid's table. */
export interface PyramidPlaces {
  /** By position. A tile is drawn over those before it. */
  readonly tiles: readonly Rect[];
  /** From the left. */
  readonly pockets: readonly Rect[];
  /** The word under the pockets. */
  readonly pocketsWord: Rect;
  /** What the picked tile needs, or what to do. */
  readonly sum: Rect;
  readonly undo: Rect;
  readonly startOver: Rect;
  readonly me: Rect;
  /** Its height follows its content. */
  readonly panel: Omit<Rect, "h">;
  /** Behind the tiles; full once they are gone. */
  readonly emblem: Rect;
}

const ROWS = 7;
/** How much of a tile's short side the row below lies on. A half has 0.22 free under its lowest pip, so no pip is ever covered. */
const OVERLAP = 0.17;

/** A computer's tiles lie: they are the largest that fit a wide window. */
const TILE = { w: 192, h: 96 };
const TILE_GAP = 6;
const POCKET_GAP = 24;
/** The middle of the pyramid, and of all that stands under it. */
const MIDDLE = 720;

/** `count` tiles in a row about the middle. */
function row(count: number, gap: number, y: number): Rect[] {
  const step = TILE.w + gap;
  const left = MIDDLE - (count * step - gap) / 2;
  return Array.from({ length: count }, (_, nth) => ({ x: left + nth * step, y, ...TILE }));
}

/** On a computer, in units of the stage every table has there (1920 × 1080). */
export function computerPlaces(count: Pockets): PyramidPlaces {
  const pockets = row(count, POCKET_GAP, 846);
  return {
    tiles: Array.from({ length: ROWS }, (_, above) => row(above + 1, TILE_GAP, 96 + above * TILE.h * (1 - OVERLAP))).flat(),
    pockets,
    pocketsWord: { x: pockets[0]!.x, y: 950, w: count * (TILE.w + POCKET_GAP) - POCKET_GAP, h: 24 },
    sum: { x: MIDDLE - 380, y: 714, w: 760, h: 104 },
    undo: { x: 1100, y: 828, w: 220, h: 58 },
    startOver: { x: 1100, y: 902, w: 220, h: 58 },
    me: { x: 240, y: 826, w: 144, h: 144 },
    panel: { x: 1440, y: 128, w: 420 },
    emblem: { x: MIDDLE - 230, y: 160, w: 460, h: 460 }
  };
}
