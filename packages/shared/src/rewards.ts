/**
 * What a player earns and nobody can buy. A reward is worn like an item, but it is not in the
 * catalogue, so it cannot be bought, and nothing is stored of it: it follows from what is owned
 * and from what the player has done.
 */
import { BOSS_TITLES } from "./bossTickets.js";
import { FRIENDS_CONFIG } from "./friends.js";
import { seasonSet } from "./seasonSets.js";
import { getStoreItem, type SeasonId, type StoreItem } from "./store-catalog.js";
import { vaultLevels, vaultSetDone } from "./vault.js";

/** What a player has done that earns rewards. */
export interface RewardFacts {
  readonly bossPoints: number;
  /** Gave to a cup that was then played to its end: one that was cancelled gave the coins back. */
  readonly clubPatron: boolean;
  /** Friends who came by the player's invitation and have played enough. One whose account is deleted since still counts. */
  readonly friendsPlayed: number;
}

/** Of who has done nothing yet, and where nobody knows what was done. */
export const NO_FACTS: RewardFacts = { bossPoints: 0, clubPatron: false, friendsPlayed: 0 };

/** Like an item in all but its price, which nobody is ever asked. */
interface Reward extends StoreItem {
  readonly price: 0;
  /** `looks`: the seasons whose look is ready. */
  readonly earned: (owned: readonly string[], facts: RewardFacts, looks: readonly SeasonId[]) => boolean;
}

/** The seasons whose look is ready: before that nobody earns it. */
export const SEASON_LOOKS: readonly SeasonId[] = ["winter", "spring", "summer", "autumn"];

/** The look of a season, for its whole collection: worn as a theme, all year. */
const seasonLook = (season: SeasonId, name: string): Reward => ({
  id: `reward.theme.${season}`,
  kind: "theme",
  name,
  price: 0,
  earned: (owned, _facts, looks) => looks.includes(season) && seasonSet(season, owned).missing.length === 0
});

/** Every reward there is. The id is `reward.` and what an item of its kind would have: its picture is found by that. */
export const REWARDS: readonly Reward[] = [
  { id: "reward.title.lord-of-doubles", kind: "title", name: "Lord of Doubles", price: 0, earned: (owned) => vaultSetDone("doubles", vaultLevels(owned)) },
  { id: "reward.back.master-vault", kind: "tile_back", name: "Master Vault", price: 0, earned: (owned) => vaultSetDone("all", vaultLevels(owned)) },
  ...BOSS_TITLES.map(({ id, name, points }): Reward => ({ id, kind: "title", name, price: 0, earned: (_owned, { bossPoints }) => bossPoints >= points })),
  { id: "reward.emblem.club-patron", kind: "medallion", name: "Club Patron", price: 0, earned: (_owned, { clubPatron }) => clubPatron },
  { id: "reward.title.the-host", kind: "title", name: "The Host", price: 0, earned: (_owned, { friendsPlayed }) => friendsPlayed >= FRIENDS_CONFIG.hostSteps.title },
  { id: "reward.frame.open-house", kind: "avatar_frame", name: "Open House", price: 0, earned: (_owned, { friendsPlayed }) => friendsPlayed >= FRIENDS_CONFIG.hostSteps.frame },
  seasonLook("winter", "Winter"),
  seasonLook("spring", "Spring"),
  seasonLook("summer", "Summer"),
  seasonLook("autumn", "Autumn")
];

/**
 * What the player owns, given what they bought: that, and the rewards it earns them. Only the
 * server knows the facts; a client asks without them, of a list the server has answered with, and
 * what they earned is in it already.
 */
export function ownedWithRewards(
  bought: readonly string[],
  facts: RewardFacts = NO_FACTS,
  looks: readonly SeasonId[] = SEASON_LOOKS
): readonly string[] {
  return [...new Set([...bought, ...REWARDS.filter(({ earned }) => earned(bought, facts, looks)).map(({ id }) => id)])];
}

/** Finds by its id whatever a player may wear. For what is sold, ask the catalogue (`getStoreItem`). */
export function getWearable(id: string): StoreItem | undefined {
  return getStoreItem(id) ?? REWARDS.find((reward) => reward.id === id);
}
