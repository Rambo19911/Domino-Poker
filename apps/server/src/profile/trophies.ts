import { FRIENDS_CONFIG, getStoreItem, KEEPER_TROPHIES, ownedWithGrants, reachedLeagueTop, TROPHY_IDS, vaultLevels, vaultSetDone, WEEKLY_TASKS, type RewardFacts, type TrophyId, type WeeklyTask } from "@domino-poker/shared";

import type { ProfileRecord } from "../storage/ProfileStore.js";

/** All that trophies are told from. */
export interface TrophyFacts extends RewardFacts, Pick<ProfileRecord, "cupsWon" | "ratedClassicWins" | "longestWinRun" | "hasFoundedTeam" | "keptLevels"> {
  /** Ids of the items bought. */
  readonly bought: readonly string[];
  /** `weekly:<week>:<task>` for each weekly task whose reward was taken. */
  readonly weeklyTaskClaims: readonly string[];
}

const BOSS_TASKS = (WEEKLY_TASKS as readonly WeeklyTask[]).filter((task) => task.variant === "weekly_bosses");

/** What the goods cost in the catalogue; one no longer sold counts as what came in its place. */
function worth(bought: readonly string[]): number {
  return ownedWithGrants(bought)
    .map((id) => getStoreItem(id))
    .reduce((sum, item) => sum + (item === undefined || item.retired ? 0 : item.price), 0);
}

const keeps = (trophy: keyof typeof KEEPER_TROPHIES) => ({ keptLevels }: TrophyFacts): boolean => keptLevels.includes(KEEPER_TROPHIES[trophy]);

const EARNED: Readonly<Record<TrophyId, (facts: TrophyFacts) => boolean>> = {
  "trophy.cup-champion": ({ cupsWon }) => cupsWon > 0,
  "trophy.vault-master": ({ bought }) => vaultSetDone("all", vaultLevels(bought)),
  // Every way to beat the bosses belongs here.
  "trophy.boss-slayer": ({ weeklyTaskClaims, bossPoints }) => bossPoints > 0 || weeklyTaskClaims.some((claim) => BOSS_TASKS.some(({ id }) => claim.endsWith(`:${id}`))),
  "trophy.club-patron": ({ clubPatron }) => clubPatron,
  "trophy.classic-champion": ({ ratedClassicWins }) => ratedClassicWins >= 25,
  "trophy.win-streak": ({ longestWinRun }) => longestWinRun >= 5,
  "trophy.high-roller": ({ bought }) => worth(bought) >= 10_000_000,
  "trophy.club-host": ({ friendsPlayed }) => friendsPlayed >= FRIENDS_CONFIG.hostSteps.trophy,
  "trophy.team-founder": ({ hasFoundedTeam }) => hasFoundedTeam,
  "trophy.emerald-keeper": keeps("trophy.emerald-keeper"),
  "trophy.sapphire-keeper": keeps("trophy.sapphire-keeper"),
  "trophy.league-champion": reachedLeagueTop
};

/** The trophies these facts earn, in the order they are shown. */
export function earnedTrophies(facts: TrophyFacts): readonly TrophyId[] {
  return TROPHY_IDS.filter((id) => EARNED[id](facts));
}
