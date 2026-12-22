import { isAce, isTrump, normalizeTile, type DominoTile } from "@domino-poker/core";
import { getStoreItem } from "@domino-poker/shared";

import { useUniformTiles } from "./uniformTiles";

/** `off`: it may not be played in this turn. `wait`: it is another player's turn. `pick`: the one that stands out from the hand. */
export type TileState = "open" | "off" | "wait" | "pick";

/** What the game says of a tile. It is drawn over the material, never in place of it. */
export type TileMark = "trump" | "ace" | "off" | "wait" | "pick";

/** What the player whose tile it is chose for it. */
export interface TileChoice {
  readonly material?: string | undefined;
  /** On show in the store: drawn as it is also for a reader who has all tiles the same. */
  readonly onShow?: boolean;
}

export interface TileLook {
  readonly marks: readonly TileMark[];
  /** `undefined`: the standard tile. */
  readonly material: TileMaterial | undefined;
}

export interface TileMaterial {
  readonly name: string;
  /** Which part of the material's picture the tile shows: how far along the room the picture has to move, from 0 to 1. */
  readonly part: Place;
  /** The same for a tile of Domino Poker's size: where the picture lies under it, in pixels. */
  readonly shift: Place;
}

interface Place {
  readonly x: number;
  readonly y: number;
}

/** `tileLook` for the reader at this screen, who may have chosen to see all tiles the same: then every one is the standard tile. */
export function useTileLook(tile: DominoTile, state: TileState, choice: TileChoice | undefined): TileLook {
  return { marks: marksOf(tile, state), material: useTileMaterial(tile, choice) };
}

/** Only what the tile is made of, for the reader at this screen: for Classic Domino, whose tiles have no rank to show. */
export function useTileMaterial(tile: DominoTile, choice: TileChoice | undefined): TileMaterial | undefined {
  const uniform = useUniformTiles();
  return tileMaterial(tile, uniform && choice?.onShow !== true ? undefined : choice);
}

/** How a face-up tile is drawn, layer by layer: the same for everyone who sees it. */
export function tileLook(tile: DominoTile, state: TileState, choice: TileChoice | undefined): TileLook {
  return { marks: marksOf(tile, state), material: tileMaterial(tile, choice) };
}

function tileMaterial(tile: DominoTile, choice: TileChoice | undefined): TileMaterial | undefined {
  const name = materialName(choice?.material);
  if (name === undefined) return undefined;
  const part = partOf(tile);
  return { name, part, shift: { x: -Math.round(part.x * ROOM.x), y: -Math.round(part.y * ROOM.y) } };
}

function marksOf(tile: DominoTile, state: TileState): readonly TileMark[] {
  if (state === "off" || state === "wait") return [state];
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
function partOf(tile: DominoTile): Place {
  const { side1: low, side2: high } = normalizeTile(tile);
  const place = (high * (high + 1)) / 2 + low;
  return { x: (place * 0.7549) % 1, y: (place * 0.5698) % 1 };
}
