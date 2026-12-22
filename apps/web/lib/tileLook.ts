import { isAce, isTrump, normalizeTile, type DominoTile } from "@domino-poker/core";
import { getStoreItem } from "@domino-poker/shared";

/** `off`: it may not be played now. `pick`: the one that stands out from the hand. */
export type TileState = "open" | "off" | "pick";

/** What the game says of a tile. It is drawn over the material, never in place of it. */
export type TileMark = "trump" | "ace" | "off" | "pick";

/** What the player whose tile it is chose for it. */
export interface TileChoice {
  readonly material?: string | undefined;
}

export interface TileLook {
  readonly marks: readonly TileMark[];
  /** `undefined`: the standard tile. */
  readonly material: { readonly name: string; readonly shift: Shift } | undefined;
}

/** Where the material's picture lies under the tile, in pixels. */
interface Shift {
  readonly x: number;
  readonly y: number;
}

/** How a face-up tile is drawn, layer by layer: the same for everyone who sees it. */
export function tileLook(tile: DominoTile, state: TileState, choice: TileChoice | undefined): TileLook {
  const name = materialName(choice?.material);
  return { marks: marksOf(tile, state), material: name === undefined ? undefined : { name, shift: shiftOf(tile) } };
}

function marksOf(tile: DominoTile, state: TileState): readonly TileMark[] {
  if (state === "off") return ["off"];
  const rank: readonly TileMark[] = isTrump(tile) ? ["trump"] : isAce(tile) ? ["ace"] : [];
  return state === "pick" ? [...rank, "pick"] : rank;
}

/** `undefined` for an item that is no material, or for one this version does not know. */
function materialName(id: string | undefined): string | undefined {
  if (id === undefined || getStoreItem(id)?.kind !== "tile_material") return undefined;
  return id.replace(/^mat\./, "");
}

/** How far the picture (190 px, see `tokens.css`) can move under a tile (76 × 140 inside its edge) and still cover it. */
const ROOM = { x: 110, y: 46 } as const;

/**
 * Each of the 28 tiles shows its own part of the picture, or a hand would look like one tile
 * printed seven times. The two steps are those of the plane's golden ratio: they spread any
 * number of points evenly.
 */
function shiftOf(tile: DominoTile): Shift {
  const { side1: low, side2: high } = normalizeTile(tile);
  const place = (high * (high + 1)) / 2 + low;
  return { x: -Math.round(((place * 0.7549) % 1) * ROOM.x), y: -Math.round(((place * 0.5698) % 1) * ROOM.y) };
}
