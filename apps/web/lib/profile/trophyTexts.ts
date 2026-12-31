import { FRIENDS_CONFIG, KEEPER_TROPHIES, keeperCoins, TROPHIES, type TrophyId } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { ShopMessages } from "../locales/shop/types";
import { shopTexts } from "../store/texts";

/** What a trophy is called: in English in every language, as the items of the store are. */
export function trophyName(id: TrophyId): string {
  return TROPHIES.find((trophy) => trophy.id === id)!.name;
}

const CONDITIONS: Readonly<Record<TrophyId, keyof ShopMessages>> = {
  "trophy.cup-champion": "trophyCupChampion",
  "trophy.vault-master": "trophyVaultMaster",
  "trophy.boss-slayer": "trophyBossSlayer",
  "trophy.club-patron": "trophyClubPatron",
  "trophy.classic-champion": "trophyClassicChampion",
  "trophy.win-streak": "trophyWinStreak",
  "trophy.high-roller": "trophyHighRoller",
  "trophy.club-host": "trophyClubHost",
  "trophy.team-founder": "trophyTeamFounder",
  "trophy.emerald-keeper": "trophyCrystalKeeper",
  "trophy.sapphire-keeper": "trophyCrystalKeeper",
  "trophy.league-champion": "trophyLeagueChampion"
};

/** What the crystal of a team asks for one of its two trophies. */
function ofCrystal(id: TrophyId) {
  const level = (KEEPER_TROPHIES as Partial<Record<TrophyId, number>>)[id];
  return level === undefined ? {} : { level, coins: keeperCoins(level) };
}

/** What it takes to earn it. */
export function trophyCondition(locale: Locale, id: TrophyId): string {
  return shopTexts(locale)(CONDITIONS[id], { worth: 10_000_000, friends: FRIENDS_CONFIG.hostSteps.trophy, ...ofCrystal(id) });
}
