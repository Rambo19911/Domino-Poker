/**
 * The vault: each of the 28 tiles can be engraved in silver, then gold, then relic. This is
 * the only place that knows how an engraving is named in the catalogue and what it costs.
 */
import { getFullSet, isAce, isTrump, tileKey, type DominoTile } from "@domino-poker/core";

import type { StoreItem } from "./store-catalog.js";

/** From the lowest: each level needs the one before. Trumps and aces are strong: they are seen the most when it matters. */
const LEVELS = [
  { level: 1, name: "Silver", ordinary: 14_000, strong: 28_000 },
  { level: 2, name: "Gold", ordinary: 65_000, strong: 120_000 },
  { level: 3, name: "Royal Relic", ordinary: 200_000, strong: 380_000 }
] as const;

type EngravedLevel = (typeof LEVELS)[number]["level"];

/** 0 standard, 1 silver, 2 gold, 3 relic. */
export type VaultLevel = 0 | EngravedLevel;

const TILES: readonly DominoTile[] = getFullSet();

/** `vault.<a>-<b>.<level>` with a ≤ b. */
function engravingId(tile: DominoTile, level: EngravedLevel): string {
  return `vault.${tileKey(tile)}.${level}`;
}

function engravingsOf(tile: DominoTile): readonly StoreItem[] {
  const strong = isTrump(tile) || isAce(tile);
  return LEVELS.map((each, index) => {
    const before = LEVELS[index - 1];
    return {
      id: engravingId(tile, each.level),
      kind: "vault_tier",
      name: `${each.name} ${tileKey(tile)}`,
      price: strong ? each.strong : each.ordinary,
      ...(before && { requires: engravingId(tile, before.level) }),
      hidden: true
    };
  });
}

/** Every engraving there is, tile by tile in the order of `getFullSet()`. */
export const VAULT_ITEMS: readonly StoreItem[] = TILES.flatMap(engravingsOf);

/** The highest level owned of each tile, in the order of `getFullSet()`. */
export function vaultLevels(owned: readonly string[]): readonly VaultLevel[] {
  const items = new Set(owned);
  return TILES.map((tile) =>
    LEVELS.reduce<VaultLevel>((highest, { level }) => (items.has(engravingId(tile, level)) ? level : highest), 0)
  );
}

export interface VaultSetProgress {
  readonly have: number;
  readonly need: number;
}

/** How many of a set's tiles are engraved to at least `from`. */
function progress(levels: readonly VaultLevel[], from: EngravedLevel, inSet: (tile: DominoTile) => boolean): VaultSetProgress {
  const need = TILES.filter(inSet).length;
  const have = TILES.filter((tile, index) => inSet(tile) && (levels[index] ?? 0) >= from).length;
  return { have, need };
}

/** How far the player is with each set: the doubles in gold, the trumps in relic, and every tile in relic. */
export function vaultSets(owned: readonly string[]): Readonly<Record<"doubles" | "trumps" | "all", VaultSetProgress>> {
  const levels = vaultLevels(owned);
  return {
    doubles: progress(levels, 2, (tile) => tile.side1 === tile.side2),
    trumps: progress(levels, 3, isTrump),
    all: progress(levels, 3, () => true)
  };
}
