import { isAce, isTrump, normalizeTile, type DominoTile } from "@domino-poker/core";
import { trumpsSparkle, vaultLevel, type VaultLevel } from "@domino-poker/shared";

import { isLivingCrystal, lookName, stillOf } from "./store/shopArt";
import { useUniformTiles } from "./uniformTiles";

/** `off`: it may not be played in this turn. `wait`: it is another player's turn. `pick`: the one that stands out from the hand. */
export type TileState = "open" | "off" | "wait" | "pick";

/** What the game says of a tile. It is drawn over the material, never in place of it. */
export type TileMark = "trump" | "ace" | "off" | "wait" | "pick";

/** What the player whose tile it is chose for it. */
export interface TileChoice {
  readonly material?: string | undefined;
  /** How far each of the 28 tiles is engraved (`PublicLoadout`). */
  readonly vault?: string | undefined;
  /** On show in the store: drawn as it is also for a reader who has all tiles the same. */
  readonly onShow?: boolean;
}

/** What a tile looks like whatever the game says of it. */
export interface TileFace {
  /** `undefined`: the standard tile. */
  readonly material: TileMaterial | undefined;
  /** What is engraved on it, over whatever it is made of: 1 silver, 2 gold, 3 relic; 0 nothing. */
  readonly vault: VaultLevel;
}

export interface TileLook extends TileFace {
  readonly marks: readonly TileMark[];
  /** A star in its corner: a trump of a player whose trumps are all relics. */
  readonly spark: boolean;
}

export interface TileMaterial {
  readonly name: string;
  /** Which part of the material's picture the tile shows: how far along the room the picture has to move, from 0 to 1. */
  readonly part: Place;
  /** The same for a tile of Domino Poker's size: where the picture lies under it, in pixels. */
  readonly shift: Place;
  /** Light lives in it, another in each of the 28: which of them it is. Missing: the material is a picture. */
  readonly light?: number;
}

interface Place {
  readonly x: number;
  readonly y: number;
}

/** `tileLook` for the reader at this screen, who may have chosen to see all tiles the same: then every one is the standard tile. */
export function useTileLook(tile: DominoTile, state: TileState, choice: TileChoice | undefined): TileLook {
  return tileLook(tile, state, useSeenChoice(choice));
}

/** Only what its player chose for the tile, for the reader at this screen: for Classic Domino, whose tiles have no rank to show. */
export function useTileFace(tile: DominoTile, choice: TileChoice | undefined): TileFace {
  return tileFace(tile, useSeenChoice(choice));
}

function useSeenChoice(choice: TileChoice | undefined): TileChoice | undefined {
  const uniform = useUniformTiles();
  return uniform && choice?.onShow !== true ? undefined : choice;
}

/** How a face-up tile is drawn, layer by layer: the same for everyone who sees it. */
export function tileLook(tile: DominoTile, state: TileState, choice: TileChoice | undefined): TileLook {
  return { marks: marksOf(tile, state), spark: isTrump(tile) && trumpsSparkle(choice?.vault), ...tileFace(tile, choice) };
}

function tileFace(tile: DominoTile, choice: TileChoice | undefined): TileFace {
  return { material: tileMaterial(tile, choice), vault: vaultLevel(choice?.vault, tile) };
}

function tileMaterial(tile: DominoTile, choice: TileChoice | undefined): TileMaterial | undefined {
  const name = materialName(choice?.material);
  if (name === undefined) return undefined;
  const nth = numberOf(tile);
  const part = partOf(nth);
  return { name, part, shift: { x: -Math.round(part.x * ROOM.x), y: -Math.round(part.y * ROOM.y) }, ...(isLivingCrystal(choice?.material) && { light: nth }) };
}

function marksOf(tile: DominoTile, state: TileState): readonly TileMark[] {
  if (state === "off" || state === "wait") return [state];
  const rank: readonly TileMark[] = isTrump(tile) ? ["trump"] : isAce(tile) ? ["ace"] : [];
  return state === "pick" ? [...rank, "pick"] : rank;
}

/** `undefined` for an item that is no material, for one this version does not know, and for one the game does not draw yet. */
function materialName(id: string | undefined): string | undefined {
  return id === undefined || stillOf(id) !== undefined ? undefined : lookName("tile_material", id);
}

/** How far the picture (190 px, see `tokens.css`) can move under a tile (76 × 140 inside its edge) and still cover it. */
const ROOM = { x: 110, y: 46 } as const;

/** Which of the 28 tiles it is, from 0, whichever way round it is held. */
function numberOf(tile: DominoTile): number {
  const { side1: low, side2: high } = normalizeTile(tile);
  return (high * (high + 1)) / 2 + low;
}

/**
 * Each of the 28 tiles shows its own part of the picture, or a hand would look like one tile
 * printed seven times. The two steps are those of the plane's golden ratio: they spread any
 * number of points evenly.
 */
const partOf = (nth: number): Place => ({ x: (nth * 0.7549) % 1, y: (nth * 0.5698) % 1 });
