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
      ...(before && { requires: engravingId(tile, before.level) })
    };
  });
}

/** Every engraving there is, tile by tile in the order of `getFullSet()`. */
export const VAULT_ITEMS: readonly StoreItem[] = TILES.flatMap(engravingsOf);

/** The engraving to buy next for a tile engraved this far; undefined for a finished one. */
export function nextEngraving(tile: DominoTile, level: VaultLevel): StoreItem | undefined {
  const next = LEVELS.find((each) => each.level === level + 1);
  return next === undefined ? undefined : VAULT_ITEMS.find((item) => item.id === engravingId(tile, next.level));
}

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

/** The sets: which tiles are in each, and the level from which a tile counts. */
const SETS = {
  doubles: { from: 2, holds: (tile) => tile.side1 === tile.side2 },
  trumps: { from: 3, holds: isTrump },
  all: { from: 3, holds: () => true }
} as const satisfies Record<string, { readonly from: EngravedLevel; readonly holds: (tile: DominoTile) => boolean }>;

export type VaultSet = keyof typeof SETS;

export function inVaultSet(set: VaultSet, tile: DominoTile): boolean {
  return SETS[set].holds(tile);
}

/** How many of a set's tiles are engraved as far as the set asks. */
function progress(set: VaultSet, levels: readonly VaultLevel[]): VaultSetProgress {
  const need = TILES.filter((tile) => inVaultSet(set, tile)).length;
  const have = TILES.filter((tile, index) => inVaultSet(set, tile) && (levels[index] ?? 0) >= SETS[set].from).length;
  return { have, need };
}

/** `levels`: of each tile, in the order of `getFullSet()`. */
export function vaultSetDone(set: VaultSet, levels: readonly VaultLevel[]): boolean {
  const { have, need } = progress(set, levels);
  return have === need;
}

/** How far the player is with each set: the doubles in gold, the trumps in relic, and every tile in relic. */
export function vaultSets(owned: readonly string[]): Readonly<Record<VaultSet, VaultSetProgress>> {
  const levels = vaultLevels(owned);
  return { doubles: progress("doubles", levels), trumps: progress("trumps", levels), all: progress("all", levels) };
}
