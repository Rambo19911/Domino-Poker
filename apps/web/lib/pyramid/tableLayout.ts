import type { Pockets } from "@domino-poker/core/pyramid";

import type { Rect } from "../classic/tableLayout";

/** Where everything stands at the pyramid's table. */
interface Places {
  /** By position. A tile is drawn over those before it. */
  readonly tiles: readonly Rect[];
  /** From the left. */
  readonly pockets: readonly Rect[];
  /** What the picked tile needs, or what to do. */
  readonly sum: Rect;
  readonly undo: Rect;
  readonly startOver: Rect;
  /** Behind the tiles; full once they are gone. */
  readonly emblem: Rect;
}

export interface ComputerPlaces extends Places {
  readonly phone: false;
  /** The word under the pockets. */
  readonly pocketsWord: Rect;
  readonly me: Rect;
  /** Its height follows its content. */
  readonly panel: Omit<Rect, "h">;
}

export interface PhonePlaces extends Places {
  readonly phone: true;
  /** Only in practice. */
  readonly newPyramid: Rect | null;
  readonly title: Rect;
  readonly help: Rect;
  readonly leave: Rect;
  /** Par, parks and time. */
  readonly figures: Rect;
  /** Scale of the phone's sizes; 1 at 390 × 844. */
  readonly k: number;
  /** Scales of the words, which a low phone would make too small by `k`: in the corner, and on the buttons. */
  readonly corner: number;
  readonly buttons: number;
}

export type PyramidPlaces = ComputerPlaces | PhonePlaces;

type Size = Pick<Rect, "w" | "h">;

const ROWS = 7;
/** How much of a tile's short side the row below lies on. A half has 0.22 free under its lowest pip, so no pip is ever covered. */
const OVERLAP = 0.17;

/** `count` in a row about the middle. */
function row(count: number, { w, h }: Size, gap: number, middle: number, y: number): Rect[] {
  const step = w + gap;
  const left = middle - (count * step - gap) / 2;
  return Array.from({ length: count }, (_, nth) => ({ x: left + nth * step, y, w, h }));
}

function pyramid(tile: Size, gap: number, middle: number, top: number): Rect[] {
  const step = tile.h - Math.min(tile.w, tile.h) * OVERLAP;
  return Array.from({ length: ROWS }, (_, above) => row(above + 1, tile, gap, middle, top + above * step)).flat();
}

/** On a computer, in units of the stage every table has there (1920 × 1080). Its tiles lie: they are the largest that fit a wide window. */
export function computerPlaces(count: Pockets): ComputerPlaces {
  const tile = { w: 192, h: 96 };
  /** The middle of the pyramid, and of all that stands under it. */
  const middle = 720;
  const pocketGap = 24;
  const pockets = row(count, tile, pocketGap, middle, 846);
  return {
    phone: false,
    tiles: pyramid(tile, 6, middle, 96),
    pockets,
    pocketsWord: { x: pockets[0]!.x, y: 950, w: count * (tile.w + pocketGap) - pocketGap, h: 24 },
    sum: { x: middle - 380, y: 714, w: 760, h: 104 },
    undo: { x: 1100, y: 828, w: 220, h: 58 },
    startOver: { x: 1100, y: 902, w: 220, h: 58 },
    me: { x: 240, y: 826, w: 144, h: 144 },
    panel: { x: 1440, y: 128, w: 420 },
    emblem: { x: middle - 230, y: 160, w: 460, h: 460 }
  };
}

/** The ways out and to the rules: the same for a finger on every phone. */
const BUTTON = { y: 8, w: 44, h: 44 };

/**
 * On an upright phone, in its pixels. The tiles stand, and what a computer has at the side stands in the
 * pyramid's empty upper corners: the pockets on the left, the numbers and the sum on the right.
 */
export function phonePlaces(count: Pockets, isPractice: boolean, width: number, height: number): PhonePlaces {
  const k = Math.min(width / 390, height / 844, 1.25);
  const middle = width / 2;
  const side = 10 * k;
  const right = width - side;
  const top = Math.max(60 * k, 58);
  const gap = 4 * k;
  const w = Math.min((width - 16 * k - (ROWS - 1) * gap) / ROWS, (height - top - 74 * k) / (2 + (ROWS - 1) * (2 - OVERLAP)));
  const tile = { w, h: 2 * w };
  const tiles = pyramid(tile, gap, middle, top);

  const [first, , second, , , third] = tiles as [Rect, Rect, Rect, Rect, Rect, Rect];
  const figuresX = first.x + w + side;
  const sumX = second.x + w + side;
  // At 1 the numbers are 78 high, beside the first row, and the sum under them is 122 wide, beside the second.
  const corner = Math.min(Math.max(k, 1), (second.y - top) / 78, (right - sumX) / 122);
  const sumY = top + 80 * corner;

  const buttons = Math.min(Math.max(k, 1), (width - 2 * side - 12 * k) / (3 * 118));
  // Never too low for a finger, nor for the two lines some languages need.
  const act = { w: 118 * buttons, h: Math.max(46 * k, 40) };
  const [undo, startOver, newPyramid = null] = row(isPractice ? 3 : 2, act, 6 * k, middle, height - 12 * k - act.h) as [Rect, Rect, Rect?];
  const emblem = 260 * k;
  return {
    phone: true,
    tiles,
    pockets: Array.from({ length: count }, (_, nth) => ({ x: side + (nth % 2) * (w + 6 * k), y: top + Math.floor(nth / 2) * (tile.h + 8 * k), ...tile })),
    sum: { x: sumX, y: sumY, w: right - sumX, h: third.y - sumY },
    undo,
    startOver,
    newPyramid,
    title: { x: side, y: BUTTON.y, w: right - 120, h: BUTTON.h },
    help: { x: width - 106, ...BUTTON },
    leave: { x: width - 54, ...BUTTON },
    figures: { x: figuresX, y: top, w: right - figuresX, h: 78 * corner },
    emblem: { x: middle - emblem / 2, y: (top + tiles.at(-1)!.y + tile.h - emblem) / 2, w: emblem, h: emblem },
    k,
    corner,
    buttons
  };
}
