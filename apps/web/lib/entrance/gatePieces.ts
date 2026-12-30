import type { Piece, Sheet } from "../crystal/sheet";
import { GRAND_ENTRANCE_SHEET } from "../store/shopArt";

/** The pieces of the gate of Grand Entrance on its sheet. */

const SHEET: Sheet = { src: GRAND_ENTRANCE_SHEET, size: [1500, 975], unit: 2 };

/** The square picture of the whole gate, in pixels of the table, and how far over the middle of that the gate's own point is. */
const WHOLE = 450;
const ABOVE = 11;

/** What is part of the gate lies where it lay in the picture of the whole, counted from the gate's own point. */
const inPlace = ([x, y, width, height, left, top]: Piece): Piece => [x, y, width, height, left - (WHOLE / 2) * SHEET.unit, top - (WHOLE / 2 + ABOVE) * SHEET.unit];

/** Pieces, and how large they are on the table. */
export interface Pieces {
  readonly sheet: Sheet;
  readonly pieces: readonly Piece[];
}

const standing = (...pieces: readonly Piece[]): Pieces => ({ sheet: SHEET, pieces: pieces.map(inPlace) });

/** The wings are placed where they hang, and what flies or shines about its own middle. */
const loose = (unit: number, ...pieces: readonly Piece[]): Pieces => ({ sheet: { ...SHEET, unit }, pieces });
const aboutMiddle = (unit: number, [wide, high]: readonly [number, number], [x, y, width, height, left, top]: Piece): Pieces => loose(unit, [x, y, width, height, left - wide / 2, top - high / 2]);
const flying = (unit: number, ...cuts: readonly (readonly [x: number, y: number, width: number, height: number])[]): Pieces =>
  loose(unit, ...cuts.map(([x, y, width, height]): Piece => [x, y, width, height, -width / 2, -height / 2]));

export const STEPS = standing([2, 887, 702, 86, 99, 814]);
export const PILLARS = standing([376, 2, 230, 403, 72, 462], [608, 2, 232, 403, 598, 462]);
/** The arch from each foot up to the key: four on the left, then four on the right. */
export const STONES = standing(
  [325, 757, 183, 94, 109, 385], [1178, 535, 203, 131, 111, 296], [1030, 535, 146, 155, 202, 226], [2, 535, 133, 220, 259, 125],
  [510, 757, 179, 92, 608, 387], [2, 757, 197, 128, 586, 299], [877, 535, 151, 160, 552, 221], [137, 535, 132, 215, 508, 130]
);
export const KEY = standing([1215, 2, 274, 304, 313, 19]);
export const WINGS = loose(2, [26, 2, 173, 527, 0, 0], [201, 2, 173, 527, 0, 0]);
/** The side of a wing that meets the viewer as it stands open. */
export const WING_EDGE = loose(2, [2, 2, 22, 531, 0, 0]);

export const FISSURE = aboutMiddle(1.4, [644, 252], [271, 535, 604, 209, 40, 32]);
export const RAYS = aboutMiddle(0.8, [400, 400], [842, 2, 371, 364, 14, 20]);
export const SPARK = aboutMiddle(2, [84, 84], [706, 887, 78, 78, 3, 3]);
export const CHUNKS = flying(0.9, [245, 757, 78, 100], [786, 887, 130, 64], [201, 757, 42, 119], [691, 757, 93, 91], [786, 757, 87, 88]);
export const GRAINS = flying(2, [918, 887, 41, 24], [988, 887, 31, 13], [961, 887, 25, 24]);
