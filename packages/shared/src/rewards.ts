/**
 * What a player earns and nobody can buy. A reward is worn like an item, but it is not in the
 * catalogue, so it cannot be bought, and nothing is stored of it: it follows from what is owned
 * and from what the player has done.
 */
import { BOSS_TITLES } from "./bossTickets.js";
import { FRIENDS_CONFIG } from "./friends.js";
import { LEAGUE_LEVELS } from "./league/config.js";
import { PUZZLE_CONFIG } from "./puzzles.js";
import { seasonSet } from "./seasonSets.js";
import { getStoreItem, type SeasonId, type StoreItem } from "./store-catalog.js";
import { FIRST_BONUS_LEVEL } from "./teams/crystal.js";
import { vaultLevels, vaultSetDone } from "./vault.js";

/** What a player has done that earns rewards. */
export interface RewardFacts {
  readonly bossPoints: number;
  /** Gave to a cup that was then played to its end: one that was cancelled gave the coins back. */
  readonly clubPatron: boolean;
  /** Friends who came by the player's invitation and have played enough. One whose account is deleted since still counts. */
  readonly friendsPlayed: number;
  /** The level of the crystal of the team they are in now; 0: in none, or it has none. */
  readonly teamLevel: number;
  /** The highest level of the league they have ever been on, wherever they are now; 0: they have never played in it. */
  readonly leagueBest: number;
  /** Puzzles of the days whose best move they have found. Practice does not count. */
  readonly puzzlesRight: number;
}

/** Of who has done nothing yet, and where nobody knows what was done. */
export const NO_FACTS: RewardFacts = { bossPoints: 0, clubPatron: false, friendsPlayed: 0, teamLevel: 0, leagueBest: 0, puzzlesRight: 0 };

/** Whether they have ever been on the highest level of the league. */
export const reachedLeagueTop = ({ leagueBest }: Pick<RewardFacts, "leagueBest">): boolean => leagueBest >= LEAGUE_LEVELS.length;

/** Like an item in all but its price, which nobody is ever asked. */
interface Reward extends StoreItem {
  readonly price: 0;
  /** Earned with a purchase: the store shows it there and then, and it does not come in a box. */
  readonly withPurchase?: true;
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
  withPurchase: true,
  earned: (owned, _facts, looks) => looks.includes(season) && seasonSet(season, owned).missing.length === 0
});

/** What one level of a team's crystal opens for all its members. */
export interface CrystalBonus extends StoreItem {
  readonly price: 0;
  readonly level: number;
}

/**
 * What the crystal of a team opens, one with each level from `FIRST_BONUS_LEVEL` on, the first first. The only list of
 * them. A player has them as long as they are in a team of that level, and nobody has them for good.
 */
export const CRYSTAL_BONUSES: readonly CrystalBonus[] = (
  [
    { id: "reward.back.frozen-crest", kind: "tile_back", name: "Frozen Crest" },
    { id: "reward.plate.crystal", kind: "nameplate", name: "Crystal Nameplate" },
    { id: "reward.frame.living", kind: "avatar_frame", name: "Living Frame" },
    { id: "reward.emblem.crest-hologram", kind: "medallion", name: "Crest Hologram" },
    { id: "reward.slam.crystal", kind: "slam_fx", name: "Crystal Slam" },
    { id: "reward.entrance.grand", kind: "entrance", name: "Grand Entrance" },
    { id: "reward.mat.living-crystal", kind: "tile_material", name: "Living Crystal" },
    { id: "reward.victory.crystal", kind: "victory_fx", name: "Crystal Victory" },
    { id: "reward.theme.crystal-cave", kind: "theme", name: "Crystal Cave" },
    { id: "reward.eye.crystal", kind: "eye", name: "Crystal Eye" }
  ] as const
).map((bonus, nth) => ({ ...bonus, price: 0, level: FIRST_BONUS_LEVEL + nth }));

/** The bonus with this id; undefined for everything else. */
export function crystalBonus(id: string): CrystalBonus | undefined {
  return CRYSTAL_BONUSES.find((bonus) => bonus.id === id);
}

/** Every reward there is. The id is `reward.` and what an item of its kind would have: its picture is found by that. */
export const REWARDS: readonly Reward[] = [
  { id: "reward.title.lord-of-doubles", kind: "title", name: "Lord of Doubles", price: 0, earned: (owned) => vaultSetDone("doubles", vaultLevels(owned)) },
  { id: "reward.back.master-vault", kind: "tile_back", name: "Master Vault", price: 0, withPurchase: true, earned: (owned) => vaultSetDone("all", vaultLevels(owned)) },
  ...BOSS_TITLES.map(({ id, name, points }): Reward => ({ id, kind: "title", name, price: 0, earned: (_owned, { bossPoints }) => bossPoints >= points })),
  { id: "reward.emblem.club-patron", kind: "medallion", name: "Club Patron", price: 0, earned: (_owned, { clubPatron }) => clubPatron },
  { id: "reward.title.the-host", kind: "title", name: "The Host", price: 0, earned: (_owned, { friendsPlayed }) => friendsPlayed >= FRIENDS_CONFIG.hostSteps.title },
  { id: "reward.frame.open-house", kind: "avatar_frame", name: "Open House", price: 0, earned: (_owned, { friendsPlayed }) => friendsPlayed >= FRIENDS_CONFIG.hostSteps.frame },
  { id: "reward.title.grand-champion", kind: "title", name: "Grand Champion", price: 0, earned: (_owned, facts) => reachedLeagueTop(facts) },
  { id: "reward.emblem.domino-league", kind: "medallion", name: "Domino League", price: 0, earned: (_owned, facts) => reachedLeagueTop(facts) },
  { id: "reward.title.the-solver", kind: "title", name: "The Solver", price: 0, earned: (_owned, { puzzlesRight }) => puzzlesRight >= PUZZLE_CONFIG.titleAt },
  seasonLook("winter", "Winter"),
  seasonLook("spring", "Spring"),
  seasonLook("summer", "Summer"),
  seasonLook("autumn", "Autumn"),
  ...CRYSTAL_BONUSES.map(({ level, ...bonus }): Reward => ({ ...bonus, earned: (_owned, { teamLevel }) => teamLevel >= level }))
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
