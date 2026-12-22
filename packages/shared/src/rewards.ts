/**
 * What a player earns and nobody can buy. A reward is worn like an item, but it is not in the
 * catalogue, so it cannot be bought, and nothing is stored of it: it follows from what is owned.
 */
import { getStoreItem, type StoreItem } from "./store-catalog.js";
import { vaultLevels, vaultSetDone } from "./vault.js";

/** Like an item in all but its price, which nobody is ever asked. */
interface Reward extends StoreItem {
  readonly price: 0;
  readonly earned: (owned: readonly string[]) => boolean;
}

/** Every reward there is. The id is `reward.` and what an item of its kind would have: its picture is found by that. */
export const REWARDS: readonly Reward[] = [
  { id: "reward.title.lord-of-doubles", kind: "title", name: "Lord of Doubles", price: 0, earned: (owned) => vaultSetDone("doubles", vaultLevels(owned)) },
  { id: "reward.back.master-vault", kind: "tile_back", name: "Master Vault", price: 0, earned: (owned) => vaultSetDone("all", vaultLevels(owned)) }
];

/** What the player owns, given what they bought: that, and the rewards it earns them. */
export function ownedWithRewards(bought: readonly string[]): readonly string[] {
  return [...new Set([...bought, ...REWARDS.filter(({ earned }) => earned(bought)).map(({ id }) => id)])];
}

/** Finds by its id whatever a player may wear. For what is sold, ask the catalogue (`getStoreItem`). */
export function getWearable(id: string): StoreItem | undefined {
  return getStoreItem(id) ?? REWARDS.find((reward) => reward.id === id);
}
