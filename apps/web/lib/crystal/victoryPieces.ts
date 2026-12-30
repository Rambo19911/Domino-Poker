import { CRYSTAL_VICTORY_SHEET } from "../store/shopArt";
import { byMiddle, type Cut, type Piece, type Pieces, type Sheet } from "./sheet";

/** The pieces of Crystal Victory on its sheet: the crown, what flies, and the frost. */

const SHEET: Sheet = { src: CRYSTAL_VICTORY_SHEET, size: [1500, 1544], unit: 1.8 };
/** So large is the picture of the whole crown. */
const WHOLE = [828, 756] as const;

/** What is part of the crown lies where it lay in the picture of the whole, counted from the middle of that. */
const standing = (...cuts: readonly Piece[]): Pieces => ({
  sheet: SHEET,
  pieces: cuts.map(([x, y, width, height, left, top]): Piece => [x, y, width, height, left - WHOLE[0] / 2, top - WHOLE[1] / 2])
});
const flying = (unit: number, ...cuts: readonly Cut[]): Pieces => byMiddle({ ...SHEET, unit }, cuts);

/** The gold of the crown, and the ring on its front that the winner looks out of. */
export const BAND = standing([819, 810, 497, 218, 165, 419]);
export const RIM = standing([385, 810, 280, 287, 281, 454]);
/** The crystals that stand behind the crest, the one in the middle first, and the young ones on the gold. */
export const TALL = standing(
  [2, 2, 64, 484, 378, 34], [421, 2, 93, 383, 425, 136], [516, 2, 95, 381, 303, 139], [68, 2, 173, 430, 452, 94],
  [243, 2, 176, 430, 206, 94], [787, 488, 181, 311, 485, 215], [2, 810, 180, 309, 161, 214], [275, 488, 252, 317, 511, 214],
  [529, 488, 256, 314, 56, 219], [2, 1121, 218, 205, 540, 325], [222, 1121, 221, 199, 60, 331], [445, 1121, 260, 185, 558, 353],
  [707, 1121, 263, 182, 3, 357], [1020, 1328, 193, 101, 583, 433], [827, 1328, 191, 103, 56, 433]
);
export const YOUNG = standing(
  [378, 1459, 37, 76, 287, 495], [519, 1459, 41, 74, 503, 498], [300, 1328, 52, 118, 228, 447], [574, 1328, 47, 112, 550, 452],
  [623, 1328, 51, 109, 191, 446], [676, 1328, 48, 108, 588, 447], [1027, 1121, 61, 153, 155, 391], [1090, 1121, 60, 146, 613, 398],
  [1258, 1121, 51, 137, 150, 396], [1311, 1121, 52, 133, 625, 400]
);
export const RAYS = flying(0.75, [613, 2, 348, 342], [963, 2, 343, 332]);
/** Pieces out of the depth of the ice, and some so near to the eye that they are only light and colour. */
export const CHUNKS = flying(
  1.2,
  [1365, 1121, 103, 132], [2, 1459, 173, 83], [972, 1121, 53, 154], [177, 1328, 121, 122], [460, 1328, 112, 115], [1152, 1121, 104, 140],
  [177, 1459, 159, 82], [69, 1328, 106, 124], [1215, 1328, 143, 96], [726, 1328, 99, 104], [354, 1328, 104, 116], [1360, 1328, 120, 86],
  [2, 1328, 65, 129], [417, 1459, 100, 75]
);
export const NEAR = flying(0.5, [634, 1459, 58, 69], [761, 1459, 85, 50], [338, 1459, 38, 77], [694, 1459, 65, 65]);
/** What the frost grows: ferns over the table, a lid over a face, and a coat over a tile that stands. */
export const FERNS = flying(1.1, [1173, 488, 194, 310], [970, 488, 201, 311], [184, 810, 199, 305]);
export const LID = flying(1.5, [2, 488, 271, 320]);
export const COAT = flying(1.5, [667, 810, 150, 254]);
/** Of gold. */
export const GRAINS = flying(1.8, [900, 1459, 37, 21], [961, 1459, 28, 12], [876, 1459, 22, 22], [848, 1459, 26, 27], [939, 1459, 20, 17]);
