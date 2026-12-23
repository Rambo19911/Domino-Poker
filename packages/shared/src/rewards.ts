/**
 * What a player earns and nobody can buy. A reward is worn like an item, but it is not in the
 * catalogue, so it cannot be bought, and nothing is stored of it: it follows from what is owned
 * and from what the player has done.
 */
import { BOSS_TITLES } from "./bossTickets.js";
import { getStoreItem, type StoreItem } from "./store-catalog.js";
import { vaultLevels, vaultSetDone } from "./vault.js";

/** What a player has done that earns rewards. */
export interface RewardFacts {
  readonly bossPoints: number;
  /** Gave to a cup that was then played to its end: one that was cancelled gave the coins back. */
  readonly clubPatron: boolean;
}

/** Like an item in all but its price, which nobody is ever asked. */
interface Reward extends StoreItem {
  readonly price: 0;
  readonly earned: (owned: readonly string[], facts: RewardFacts) => boolean;
}

/** Every reward there is. The id is `reward.` and what an item of its kind would have: its picture is found by that. */
export const REWARDS: readonly Reward[] = [
  { id: "reward.title.lord-of-doubles", kind: "title", name: "Lord of Doubles", price: 0, earned: (owned) => vaultSetDone("doubles", vaultLevels(owned)) },
  { id: "reward.back.master-vault", kind: "tile_back", name: "Master Vault", price: 0, earned: (owned) => vaultSetDone("all", vaultLevels(owned)) },
  ...BOSS_TITLES.map(({ id, name, points }): Reward => ({ id, kind: "title", name, price: 0, earned: (_owned, { bossPoints }) => bossPoints >= points })),
  { id: "reward.emblem.club-patron", kind: "medallion", name: "Club Patron", price: 0, earned: (_owned, { clubPatron }) => clubPatron }
];

/**
 * What the player owns, given what they bought: that, and the rewards it earns them. Only the
 * server knows the facts; a client asks without them, of a list the server has answered with, and
 * what they earned is in it already.
 */
export function ownedWithRewards(bought: readonly string[], facts: RewardFacts = { bossPoints: 0, clubPatron: false }): readonly string[] {
  return [...new Set([...bought, ...REWARDS.filter(({ earned }) => earned(bought, facts)).map(({ id }) => id)])];
}

/** Finds by its id whatever a player may wear. For what is sold, ask the catalogue (`getStoreItem`). */
export function getWearable(id: string): StoreItem | undefined {
  return getStoreItem(id) ?? REWARDS.find((reward) => reward.id === id);
}
