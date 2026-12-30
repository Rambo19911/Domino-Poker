import type { Point } from "./geometry";

/** Where the tiles of a table are on the page. Every table names its parts in the same way, so an effect needs nothing from it. */
export interface TableTiles {
  /** The table is drawn on it at one size, and it is made larger or smaller to fit the screen. */
  readonly stage: HTMLElement;
  /** The table as a phone shows it. */
  readonly phone: boolean;
  /** The trick on the table, in the order its tiles came; in Classic Domino the line, from its left end. */
  readonly trick: readonly HTMLElement[];
  /** The player's own tiles: the pictures, not the buttons they lie in. */
  readonly hand: readonly HTMLElement[];
  /** The tiles of the others, and all that are laid open at a round's end. */
  readonly others: readonly HTMLElement[];
  /** What a finger or a mouse can press: it stays where it is, whatever the table does. */
  readonly pressable: readonly HTMLElement[];
}

/** The small table of the store (`components/shop/SlamPreview.tsx`) is as large as a phone's. */
const PHONE = ".mpmStage, .classicPhone, .slamStage";

export function tableTiles(root: ParentNode): TableTiles | null {
  const stage = root.querySelector<HTMLElement>(`.fixedStage, ${PHONE}`);
  return stage === null ? null : tilesOn(stage);
}

/** One of the others' tiles whose face everybody sees. */
export const isOpenTile = (tile: HTMLElement): boolean => tile.matches(".revealedTile, .classicOpen");

/** The stage that a part of a table lies on. */
export const stageOf = (part: Element): HTMLElement | null => part.closest<HTMLElement>(`.fixedStage, ${PHONE}`);

export function tilesOn(stage: HTMLElement): TableTiles {
  const all = (selector: string): HTMLElement[] => [...stage.querySelectorAll<HTMLElement>(selector)];
  return {
    stage,
    phone: stage.matches(PHONE),
    trick: all(":is(.playedTileWithLabel, .mpmTrickTile, .slamStageTile) .dominoTile, .classicLineTile"),
    hand: all(":is(.humanTileButton, .mpmHandTile) .dominoTile, .classicHandTile .classicTile"),
    others: all(":is(.hiddenTile, .classicBack):not(.revealedTile *), .revealedTile, .classicOpen"),
    pressable: all("button, a, input")
  };
}

/** The pictures of a table's players, in the order in which it draws them: every table draws them in one of these. */
export const playersOn = (stage: HTMLElement): readonly HTMLElement[] => [...stage.querySelectorAll<HTMLElement>(".playerProfileWrap, .mpmProfileWrap")];

/** Where a tile lies on its stage, in the stage's own pixels. */
export interface Place {
  readonly centre: Point;
  readonly width: number;
  readonly height: number;
}

/** Where the parts of a stage lie on it, in its own pixels: it is drawn larger or smaller than it is. */
export function stagePlaces(stage: HTMLElement): { readonly box: DOMRect; readonly zoom: number; readonly placeOf: (element: HTMLElement) => Place } {
  const box = stage.getBoundingClientRect();
  const zoom = box.width / stage.offsetWidth || 1;
  const placeOf = (element: HTMLElement): Place => {
    if (element.matches(".classicLineTile")) return placeInLine(element);
    const at = element.getBoundingClientRect();
    return { centre: { x: (at.left + at.width / 2 - box.left) / zoom, y: (at.top + at.height / 2 - box.top) / zoom }, width: at.width / zoom, height: at.height / zoom };
  };
  return { box, zoom, placeOf };
}

/**
 * Where the table lays an element, however an effect or an animation of its own moves
 * it: counted from the page and in whole pixels, so only good to see whether, and how
 * far, it was laid elsewhere.
 */
export function laidAt(element: HTMLElement): Place {
  if (element.matches(".classicLineTile")) return placeInLine(element);
  const { offsetWidth: width, offsetHeight: height } = element;
  const centre = { x: width / 2, y: height / 2 };
  for (let at: Element | null = element; at instanceof HTMLElement; at = at.offsetParent) {
    centre.x += at.offsetLeft + (at.offsetParent?.clientLeft ?? 0);
    centre.y += at.offsetTop + (at.offsetParent?.clientTop ?? 0);
  }
  return { centre, width, height };
}

/** As the table has written it on the tile: a line that has grown is still on its way there on the screen, and its tiles still change their size. */
function placeInLine(tile: HTMLElement): Place {
  const [left = 0, top = 0, short = 0] = [tile.style.left, tile.style.top, tile.style.fontSize].map(Number.parseFloat);
  const [width, height] = tile.matches(".lying") ? [2 * short, short] : [short, 2 * short];
  return { centre: { x: left + width / 2, y: top + height / 2 }, width, height };
}
