import type { Point } from "./geometry";

/** Where the tiles of a table are on the page. Every table names its parts in the same way, so an effect needs nothing from it. */
export interface TableTiles {
  /** The table is drawn on it at one size, and it is made larger or smaller to fit the screen. */
  readonly stage: HTMLElement;
  /** The table as a phone shows it. */
  readonly phone: boolean;
  /** The trick on the table, in the order its tiles came. */
  readonly trick: readonly HTMLElement[];
  /** The player's own tiles: the pictures, not the buttons they lie in. */
  readonly hand: readonly HTMLElement[];
  /** The tiles of the others, face down. */
  readonly others: readonly HTMLElement[];
  /** What a finger or a mouse can press: it stays where it is, whatever the table does. */
  readonly pressable: readonly HTMLElement[];
}

export function tableTiles(root: ParentNode): TableTiles | null {
  const stage = root.querySelector<HTMLElement>(".fixedStage, .mpmStage");
  if (stage === null) return null;
  const all = (selector: string): HTMLElement[] => [...stage.querySelectorAll<HTMLElement>(selector)];
  return {
    stage,
    phone: stage.matches(".mpmStage"),
    trick: all(":is(.playedTileWithLabel, .mpmTrickTile) .dominoTile"),
    hand: all(":is(.humanTileButton, .mpmHandTile) .dominoTile"),
    others: all(".hiddenTile"),
    pressable: all("button, a, input")
  };
}

/** Where the parts of a stage lie on it, in its own pixels: it is drawn larger or smaller than it is. */
export function stagePlaces(stage: HTMLElement): { readonly box: DOMRect; readonly zoom: number; readonly centreOf: (element: Element) => Point } {
  const box = stage.getBoundingClientRect();
  const zoom = box.width / stage.offsetWidth || 1;
  const centreOf = (element: Element): Point => {
    const at = element.getBoundingClientRect();
    return { x: (at.left + at.width / 2 - box.left) / zoom, y: (at.top + at.height / 2 - box.top) / zoom };
  };
  return { box, zoom, centreOf };
}
