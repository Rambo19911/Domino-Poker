import { pieceOf, type Pieces } from "./sheet";

/** The elements that a scene is built of by hand, beside the page's own. */

export function part(className: string, ...inside: readonly (Node | string)[]): HTMLElement {
  const element = document.createElement("div");
  element.className = className;
  element.append(...inside);
  return element;
}

/** An empty one, which the stylesheet fills. */
export const light = (className: string): HTMLElement => {
  const element = document.createElement("i");
  element.className = className;
  return element;
};

export const drawn = ({ sheet, pieces }: Pieces): HTMLElement[] => pieces.map((piece) => pieceOf(sheet, piece));
/** One of them; they are taken by turns. */
export const one = ({ sheet, pieces }: Pieces, nth = 0): HTMLElement => pieceOf(sheet, pieces[nth % pieces.length]!);
