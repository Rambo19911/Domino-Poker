import { FROZEN_CREST_SHEET } from "../store/shopArt";
import type { Piece, Sheet } from "./sheet";

/**
 * Frozen Crest: the hand is one stone, cut into tiles. Its bands run on from tile to tile, and every cut passes them at the
 * same height: whatever tile leaves, the others are one stone again. A picture says where a tile lies in the stone, and never
 * which tile it is.
 */

export const SHEET: Sheet = { src: FROZEN_CREST_SHEET, size: [1454, 1027], unit: 2.5 };
/** The picture of a tile is a pixel of the page larger than the tile on every side. */
export const EDGE = SHEET.unit;

/** The tiles of a whole stone. */
export const PIECES = 7;
/** Shown by a tile that is drawn alone. */
export const MIDDLE = 3;

const row = (y: number): readonly Piece[] => Array.from({ length: PIECES }, (_, nth) => [2 + nth * 207, y, 205, 365, 0, 0] as const);
export const STONE = row(2);
/** The stone with its light on. */
export const LIT = row(369);
/** The crystals that stand before the crest. */
export const FRONT: readonly Piece[] = [
  [784, 736, 184, 129, 11, 187], [1156, 736, 183, 127, 11, 173], [2, 913, 183, 112, 11, 192], [970, 736, 184, 129, 10, 182],
  [187, 913, 183, 103, 11, 197], [601, 736, 181, 130, 14, 176], [415, 736, 184, 132, 10, 183]
];
/** Two halves of a tile; the second grows from below. */
export const RIME: readonly Piece[] = [[209, 736, 204, 173, 1, 0], [2, 736, 205, 175, 0, 1]];
export const SPLINTERS: readonly Piece[] = [
  [855, 913, 72, 48, 43, 73], [372, 913, 30, 101, 75, 33], [455, 913, 43, 87, 70, 43], [546, 913, 71, 78, 45, 50], [741, 913, 65, 58, 66, 64],
  [500, 913, 44, 85, 72, 45], [619, 913, 67, 70, 49, 56], [688, 913, 51, 69, 69, 56], [404, 913, 49, 101, 61, 34], [808, 913, 45, 49, 63, 70]
];

/** A tile, in pixels of the table. */
export const TILE = { width: 80, height: 144 } as const;

/** The rime of a deal, in milliseconds: how long after one tile it begins on the next, grows and melts. Its sound is made to these. */
export const RIME_MS = { next: 60, grows: 300, melts: 900 } as const;

/** The pieces of a hand of so many tiles, from its left: a part of the stone that hangs together. */
export function piecesOf(count: number): readonly number[] {
  const first = Math.floor((PIECES - count) / 2);
  return Array.from({ length: count }, (_, nth) => first + nth);
}

/**
 * The pieces once the hand holds `count` tiles. The table never says which tile was played, and its picture must not say it
 * either: the piece that goes is a throw of dice, for one's own page alone. `gone`: unless everybody sees which it is.
 */
export function piecesLeft(pieces: readonly number[], count: number, gone = Math.floor(Math.random() * pieces.length)): readonly number[] {
  return count >= pieces.length ? pieces : piecesLeft(pieces.filter((_, nth) => nth !== gone), count);
}

/** How a hand lies on the table: upright, or on its side, with the stone's left end up (90) or down (-90). */
export type Turn = 0 | 90 | -90;

export interface Spot {
  readonly left: number;
  readonly top: number;
}

/** How far along its stone a tile lies. */
export const along = (turn: Turn, { left, top }: Spot): number => ({ 0: left, 90: top, [-90]: -top })[turn];

/** The places of a hand's tiles, from the stone's left end. */
export const fromLeft = (turn: Turn, spots: readonly Spot[]): readonly Spot[] => [...spots].sort((a, b) => along(turn, a) - along(turn, b));

/** The corner of a tile that is the upper left one of its picture, however the tile lies. */
export const cornerOf = (turn: Turn, { left, top }: Spot): Spot => ({ left: turn === 90 ? left + TILE.height : left, top: turn === -90 ? top + TILE.width : top });
