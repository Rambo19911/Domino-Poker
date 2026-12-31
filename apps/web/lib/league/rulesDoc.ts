import { CRYSTAL_BONUSES, getStoreItem, league, SUPPORT_HUMAN_ITEM_ID } from "@domino-poker/shared";

import type { ClassicRuleSection } from "../classic/rulesDoc";
import { getAppStrings, type Locale } from "../i18n";
import { ruleSection } from "../ruleSection";
import { SITE_NAME } from "../site";
import { LIGHTNING } from "../slam/strike";
import { formatInstant } from "../text/format";
import type { LeagueTexts } from "./texts";

/** The numbers the rules speak of. */
export interface LeagueRuleNumbers extends Readonly<Record<"rounds" | "bots" | "base" | "epicFrom" | "groupSize" | "limitedFrom" | "bestUp" | "absenceFalls" | "prizeDays", number>> {
  /** From the lowest to the highest. */
  readonly levels: readonly league.LeagueLevel[];
  readonly rating: { readonly start: number; readonly weekLimit: number };
}

const LEAGUE_NUMBERS: LeagueRuleNumbers = { ...league.LEAGUE_CONFIG, levels: league.LEAGUE_LEVELS, rating: league.RATING_CONFIG };

/** Weeks and days of the league begin and end at this hour of UTC. */
const MIDNIGHT = 0;
const DAYS_OF_WEEK = 7;

/**
 * The rules of the league as a document: the same for its window and for a public page. The numbers are the configuration's,
 * never the text's. Whoever changes what the server does in the league changes the sentence with it.
 */
export function leagueRules(t: LeagueTexts, locale: Locale, numbers: LeagueRuleNumbers = LEAGUE_NUMBERS): readonly ClassicRuleSection[] {
  const { rounds, bots, base, epicFrom, groupSize, limitedFrom, bestUp, absenceFalls, prizeDays, levels, rating } = numbers;
  const clock = formatInstant(locale, MIDNIGHT, "time", "UTC");
  const tileOf = (level: number): string => levels[level - 1]!.tile;
  return [
    ruleSection("week", t("rulesWeekTitle"), t("rulesWeek", { clock, days: DAYS_OF_WEEK })),
    ruleSection("game", t("rulesGameTitle"), t("rulesGame", { rounds, bots, game: SITE_NAME }), t("rulesUnfinished", { clock })),
    ruleSection("points", t("rulesPointsTitle"), t("rulesPoints", { base, level: tileOf(epicFrom), ...clubBots(locale) })),
    ruleSection(
      "levels",
      t("rulesLevelsTitle"),
      t("rulesLevels", { levels: levels.length, lowest: tileOf(1), highest: tileOf(levels.length) }),
      t("rulesLevelsMove", { safe: levels.filter(({ down }) => down === null).length }),
      t("rulesLevelsAway", { most: absenceFalls }),
      t("rulesLevelsNeed")
    ),
    ruleSection(
      "group",
      t("rulesGroupTitle"),
      t("rulesGroup", { size: groupSize }),
      t("rulesGroupBest", { many: limitedFrom, best: bestUp }),
      t("rulesGroupShared"),
      t("rulesGroupHidden"),
      t("rulesGroupBots")
    ),
    ruleSection("prize", t("rulesPrizeTitle"), t("rulesPrize", { days: prizeDays })),
    ruleSection("help", t("rulesHelpTitle"), t("rulesHelp", HELP)),
    ruleSection("rating", t("rating"), t("rulesRating", { start: rating.start, limit: rating.weekLimit, game: SITE_NAME }))
  ];
}

/** What helps in a game, by the names it has in every language. */
const HELP = {
  sage: getStoreItem(SUPPORT_HUMAN_ITEM_ID)!.name,
  lightning: getStoreItem(LIGHTNING)!.name,
  eye: CRYSTAL_BONUSES.find(({ kind }) => kind === "eye")!.name
};

/** The club bot of the lowest and of the highest level, as the settings of a game call them. */
function clubBots(locale: Locale): { readonly weaker: string; readonly stronger: string } {
  const { difficultyMedium: medium, difficultyEpic: epic } = getAppStrings(locale);
  const names = { medium, epic };
  return { weaker: names[league.clubBotOf(1)], stronger: names[league.clubBotOf(league.LEAGUE_LEVELS.length)] };
}
