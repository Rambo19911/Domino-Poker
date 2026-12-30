import type { CSSProperties } from "react";

/** One picture that holds many, for what a team's crystal opens. */
export interface Sheet {
  readonly src: string;
  readonly size: readonly [width: number, height: number];
  /** So many pixels of the picture to one of the page. */
  readonly unit: number;
}

/** Where a piece lies on its sheet, and how far it lay from the corner of the picture it was cut from: all in the sheet's own pixels. */
export type Piece = readonly [x: number, y: number, width: number, height: number, left: number, top: number];

/** Pieces of one sheet, and how large they are on the page. */
export interface Pieces {
  readonly sheet: Sheet;
  readonly pieces: readonly Piece[];
}

/** Where a piece lies on its sheet, for what has no place of its own in a larger picture: it is placed by its middle. */
export type Cut = readonly [x: number, y: number, width: number, height: number];

export const byMiddle = (sheet: Sheet, cuts: readonly Cut[]): Pieces => ({ sheet, pieces: cuts.map(([x, y, width, height]): Piece => [x, y, width, height, -width / 2, -height / 2]) });

/** A size in pixels of the page. What is drawn smaller as a whole says how large one of them is (`--piece-px`). */
const px = (size: number): string => `calc(${Math.round(size * 1e3) / 1e3} * var(--piece-px, 1px))`;

/** The piece as an element of its own. */
export function pieceOf(sheet: Sheet, piece: Piece): HTMLElement {
  const element = document.createElement("i");
  Object.assign(element.style, pieceStyle(sheet, piece));
  return element;
}

/** An empty element with this style shows the piece in its place. `edge`: so much of the picture lies outside the thing it is a picture of. */
export function pieceStyle({ src, size, unit }: Sheet, [x, y, width, height, left, top]: Piece, edge = 0): CSSProperties {
  const at = (length: number): string => px(length / unit);
  return {
    left: at(left - edge),
    top: at(top - edge),
    width: at(width),
    height: at(height),
    backgroundImage: `url(${src})`,
    backgroundPosition: `${at(-x)} ${at(-y)}`,
    backgroundSize: `${at(size[0])} ${at(size[1])}`
  };
}

/** The same in parts of a box that is `side` pixels wide and high, however large that is drawn. */
export function partStyle({ src, size: [across, down], unit }: Sheet, [x, y, width, height, left, top]: Piece, side: number): CSSProperties {
  const part = (length: number, whole: number): string => `${((100 * length) / whole).toFixed(3)}%`;
  const box = side * unit;
  return {
    left: part(left, box),
    top: part(top, box),
    width: part(width, box),
    height: part(height, box),
    backgroundImage: `url(${src})`,
    backgroundPosition: `${part(x, across - width)} ${part(y, down - height)}`,
    backgroundSize: `${part(across, width)} ${part(down, height)}`
  };
}
