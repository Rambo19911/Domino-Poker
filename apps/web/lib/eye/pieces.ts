import { pieceOf, type Piece, type Sheet } from "../crystal/sheet";

/** The pieces the eye of light is drawn with: all on one sheet, each placed by its own middle. */

export const EYE_SHEET = "/assets/teams/eye/eye.webp";
/** The sign as it stays on a tile, one for a back and one for a tile whose value is seen. */
export const EYE_SIGNS = { back: "/assets/teams/eye/sign-back.avif", open: "/assets/teams/eye/sign-open.avif" } as const;

export type SignKind = keyof typeof EYE_SIGNS;

interface Cut {
  /** The picture it was cut from. */
  readonly whole: readonly [width: number, height: number];
  readonly cuts: readonly Piece[];
  /** So many pixels of the sheet to one of the table. */
  readonly unit: number;
  /** How far down that picture the middle of the thing is. */
  readonly middle: number;
}

const CUTS = {
  light: { whole: [325, 255], cuts: [[372, 2, 305, 237, 10, 22]], unit: 2, middle: 0.5727 },
  white: { whole: [244, 191], cuts: [[2, 585, 158, 96, 43, 61]], unit: 1.5, middle: 0.5727 },
  core: { whole: [325, 255], cuts: [[548, 366, 123, 122, 101, 85]], unit: 2, middle: 0.5727 },
  ray: { whole: [180, 240], cuts: [[679, 2, 114, 217, 34, 3], [2, 366, 114, 217, 33, 3]], unit: 1, middle: 0.0208 },
  glass: { whole: [210, 370], cuts: [[2, 2, 202, 362, 4, 4]], unit: 2.5, middle: 0.5 },
  pool: { whole: [159, 110], cuts: [[316, 585, 151, 84, 4, 0]], unit: 1, middle: 0.5 },
  edge: { whole: [174, 270], cuts: [[206, 2, 164, 260, 5, 5]], unit: 1.5, middle: 0.5 },
  /** Its lids, shut. */
  "shut-back": { whole: [140, 140], cuts: [[673, 366, 124, 98, 8, 21]], unit: 2, middle: 0.5 },
  "shut-open": { whole: [88, 88], cuts: [[537, 585, 80, 64, 4, 12]], unit: 2, middle: 0.5 },
  /** The button, its lids shut, and the same with light in its stones. */
  jewel: { whole: [246, 229], cuts: [[344, 366, 202, 189, 22, 20]], unit: 2, middle: 0.5538 },
  lit: { whole: [246, 229], cuts: [[118, 366, 224, 216, 12, 7]], unit: 2, middle: 0.5538 },
  ball: { whole: [246, 229], cuts: [[162, 585, 152, 90, 47, 82]], unit: 2, middle: 0.5538 },
  iris: { whole: [246, 229], cuts: [[469, 585, 66, 67, 90, 93]], unit: 2, middle: 0.5538 },
  comet: { whole: [180, 39], cuts: [[619, 585, 167, 36, 10, 2]], unit: 1.5, middle: 0.5 }
} as const satisfies Readonly<Record<string, Cut>>;

const SHEET: Omit<Sheet, "unit"> = { src: EYE_SHEET, size: [900, 683] };

/** What it takes to draw one: its sheet at its own size, or `scale` times as large, and where it lies there, counted from its middle. */
export function eyeCut(kind: keyof typeof CUTS, nth = 0, scale = 1): { readonly sheet: Sheet; readonly piece: Piece } {
  const { whole, cuts, unit, middle }: Cut = CUTS[kind];
  const [x, y, width, height, left, top] = cuts[nth]!;
  return { sheet: { ...SHEET, unit: unit / scale }, piece: [x, y, width, height, left - whole[0] / 2, top - whole[1] * middle] };
}

/** One of them as an element, its middle on the corner of what it is put into. */
export function eyePiece(kind: keyof typeof CUTS, nth = 0, scale = 1): HTMLElement {
  const { sheet, piece } = eyeCut(kind, nth, scale);
  return pieceOf(sheet, piece);
}

/** An element with others in it. */
export function box(name: string, ...inside: readonly HTMLElement[]): HTMLElement {
  const element = document.createElement("span");
  element.className = name;
  element.append(...inside);
  return element;
}

/** The same at a place of what it is put into. */
export function boxAt([left, top]: Point, name: string, ...inside: readonly HTMLElement[]): HTMLElement {
  const element = box(name, ...inside);
  Object.assign(element.style, { left: `${left}px`, top: `${top}px` });
  return element;
}

/** From the corner of a tile's own box, in pixels of the table. */
export type Point = readonly [x: number, y: number];
