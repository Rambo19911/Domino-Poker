import { CRYSTAL_BACK, CRYSTAL_BONUSES, CRYSTAL_LEVELS, CRYSTAL_SHARE, FIRST_BONUS_LEVEL, KEEPER_TROPHIES, keeperCoins, TEAM_CONFIG, TEAM_PRICE, TROPHIES, type CrystalLevel } from "@domino-poker/shared";

import { CLASSIC_NAME, FIVES_NAME } from "../classic/brand";
import type { ClassicRuleSection } from "../classic/rulesDoc";
import type { Locale } from "../i18n";
import { ruleSection } from "../ruleSection";
import { SITE_NAME } from "../site";
import { formatList, formatNumber } from "../text/format";
import { intlTags } from "../text/translate";
import { RING } from "./bonuses";
import type { TeamTexts } from "./texts";

/** A trophy for who has put so many coins into the crystal by the time it reaches a level. */
interface Keeper {
  readonly name: string;
  readonly level: number;
  readonly coins: number;
}

/** The numbers the rules speak of. */
export interface TeamRuleNumbers extends Readonly<Record<"price" | "maxMembers" | "requestDays" | "trustDays" | "trustGames" | "awayDays" | "rejoinDays" | "disbandDays" | "rankedMembers", number>> {
  readonly crystal: {
    /** From the first to the last. */
    readonly levels: readonly CrystalLevel[];
    readonly share: { readonly base: number; readonly each: number };
    /** The levels at which a tenth comes back, and the setting of the crest changes. */
    readonly backAt: readonly number[];
    readonly keepers: { readonly emerald: Keeper; readonly sapphire: Keeper };
  };
}

const keeper = (id: keyof typeof KEEPER_TROPHIES): Keeper => {
  const level = KEEPER_TROPHIES[id];
  return { name: TROPHIES.find((trophy) => trophy.id === id)!.name, level, coins: keeperCoins(level) };
};

export const TEAM_NUMBERS: TeamRuleNumbers = {
  ...TEAM_CONFIG,
  price: TEAM_PRICE,
  crystal: {
    levels: CRYSTAL_LEVELS,
    share: CRYSTAL_SHARE,
    backAt: CRYSTAL_BACK.levels,
    keepers: { emerald: keeper("trophy.emerald-keeper"), sapphire: keeper("trophy.sapphire-keeper") }
  }
};

/** What stands in one row of the table of levels, and over its columns. */
export type LevelCells = Readonly<Record<"level" | "costs" | "days" | "pays", string>>;

/** The section that is a table: what each level of the crystal costs, asks and pays. */
export interface LevelTable {
  readonly id: string;
  readonly title: string;
  readonly heads: LevelCells;
  readonly rows: readonly LevelCells[];
}

/** The section with a picture for each of its points: what the levels of the crystal open. */
export interface BonusList {
  readonly id: string;
  readonly title: string;
  readonly intro: string;
  /** The first level first. `title`: its name and its level. */
  readonly bonuses: readonly { readonly title: string; readonly says: string; readonly picture: string }[];
}

export type TeamRuleSection = ClassicRuleSection | LevelTable | BonusList;

export const isLevelTable = (section: TeamRuleSection): section is LevelTable => "rows" in section;
export const isBonusList = (section: TeamRuleSection): section is BonusList => "bonuses" in section;

/**
 * The rules of Teams as a document. The numbers are the configuration's, never the text's. Players give coins away by what
 * stands here: whoever changes what the server does about a team changes the sentence with it.
 */
export function teamRules(t: TeamTexts, locale: Locale, numbers: TeamRuleNumbers = TEAM_NUMBERS): readonly TeamRuleSection[] {
  const { price, maxMembers, requestDays, trustDays, trustGames, awayDays, rejoinDays, disbandDays } = numbers;
  return [
    ruleSection("team", t("rulesTeamTitle"), t("rulesTeam", { members: maxMembers, price })),
    ruleSection("join", t("rulesJoinTitle"), t("rulesJoin", { days: requestDays })),
    ruleSection("bank", t("bank"), t("rulesBank")),
    ruleSection("requests", t("requests"), t("rulesRequests", { days: requestDays })),
    crystalRules(t, locale, numbers),
    levelTable(t, locale, numbers.crystal.levels),
    bonusList(t),
    eyeRules(t),
    ruleSection("who", t("rulesWhoTitle"), t("rulesWho", { days: trustDays, games: trustGames })),
    ruleSection("leader", t("leader"), t("rulesLeader", { days: awayDays })),
    ruleSection("leave", t("rulesLeaveTitle"), t("rulesLeave"), t("rulesLeaveWait", { days: rejoinDays }), t("rulesLeaveNoWait"), t("rulesLeaveRemoved"), t("rulesLeaveLast")),
    ruleSection("disband", t("rulesDisbandTitle"), t("rulesDisband", { days: disbandDays }), t("rulesDisbandUntil"), t("rulesDisbandSave")),
    ruleSection("rating", t("rating"), rulesOfRating(t, numbers))
  ];
}

/** How the table of the teams is made, here and behind the question mark of that table. */
export const rulesOfRating = (t: TeamTexts, { rankedMembers, awayDays }: Pick<TeamRuleNumbers, "rankedMembers" | "awayDays"> = TEAM_NUMBERS): string =>
  t("rulesRating", { clock: DAY_ENDS, members: rankedMembers, days: awayDays });

/** The days of the game are those of UTC. */
const DAY_ENDS = "00:00";

function crystalRules(t: TeamTexts, locale: Locale, { maxMembers, crystal: { levels, share, backAt, keepers } }: TeamRuleNumbers): ClassicRuleSection {
  const percent = new Intl.NumberFormat(intlTags(locale), { style: "percent" });
  const shareOf = (part: number): string => percent.format(part / 100);
  const most = Math.max(...levels.map(({ income }) => income));
  const back = formatList(locale, backAt.map(String), "conjunction");
  const { emerald, sapphire } = keepers;
  return ruleSection(
    "crystal",
    t("tabCrystal"),
    t("rulesCrystal", { levels: levels.length }),
    t("rulesCrystalPays", { clock: DAY_ENDS, one: shareOf(share.base + share.each), each: shareOf(share.each), members: maxMembers }),
    t("rulesCrystalCounts", { level: levels.findIndex(({ income }) => income === most) + 1 }),
    t("rulesCrystalDays", { days: Math.max(...levels.map(({ days }) => days)) }),
    t("rulesBack", { levels: back }),
    t("rulesTrophies", { first: emerald.level, least: emerald.coins, emerald: emerald.name, second: sapphire.level, more: sapphire.coins, sapphire: sapphire.name }),
    t("rulesCrest", { levels: back })
  );
}

function levelTable(t: TeamTexts, locale: Locale, levels: readonly CrystalLevel[]): LevelTable {
  const written = (value: number): string => formatNumber(locale, value);
  return {
    id: "levels",
    title: t("rulesLevelTable"),
    heads: { level: t("showCrystalLevel"), costs: t("rulesTableCosts"), days: t("rulesTableDays"), pays: t("rulesTablePays") },
    rows: levels.map(({ price, days, income }, nth) => ({ level: written(nth + 1), costs: written(price), days: written(days), pays: written(income) }))
  };
}

function bonusList(t: TeamTexts): BonusList {
  return {
    id: "bonuses",
    title: t("rulesBonusesTitle"),
    intro: t("rulesBonuses", { first: FIRST_BONUS_LEVEL, last: CRYSTAL_LEVELS.length }),
    bonuses: RING.map(({ bonus: { name, level }, icon, rules }) => ({ title: t("bonusOpen", { bonus: name, level }), says: t(rules, { game: SITE_NAME, classic: CLASSIC_NAME, fives: FIVES_NAME }), picture: icon.still }))
  };
}

/** The one bonus that acts in the game: everybody at a table may meet it. */
const eyeRules = (t: TeamTexts): ClassicRuleSection =>
  ruleSection(
    "eye",
    CRYSTAL_BONUSES.find(({ kind }) => kind === "eye")!.name,
    t("rulesEye"),
    t("rulesEyeSeen"),
    t("rulesEyeWhere", { game: SITE_NAME, classic: CLASSIC_NAME, fives: FIVES_NAME }),
    t("rulesEyeKept"),
    t("rulesEyeSage")
  );
