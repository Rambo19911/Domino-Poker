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
