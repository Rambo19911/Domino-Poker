import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { COVERS, LEVELS } from "@domino-poker/core/pyramid";
import {
  averageOfRing,
  averageOfSpin,
  BOSS_TICKET_ROUNDS,
  BOSS_TICKETS,
  FRIENDS_CONFIG,
  INVITE_COINS,
  keeperCoins,
  KEEPER_TROPHIES,
  league,
  LETTERS_CONFIG,
  MAX_HINTS_PER_ROUND,
  PUZZLE_COINS,
  PUZZLE_CONFIG,
  PYRAMID_CLEAR_COINS,
  TEAM_CONFIG,
  TEAM_PRICE,
  TREE_STEPS,
  WEEKLY_TASKS,
  WHEEL_FIELDS
} from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { TARGETS } from "../../lib/classic/targets";
import { locales, type Locale } from "../../lib/i18n";
import { intlTags, type PluralCategory, type PluralForms } from "../../lib/text/translate";

/**
 * "2 games", "20 games": in many languages the word changes with the number, so a text with a number
 * beside a noun has plural forms (`lib/text/translate.ts`). One without them is right only while its
 * number never leaves one form. The texts are found by their English words, in every table. NUMBERS
 * says with which numbers the game really shows them, SAME_WORD which need no other word.
 */
const TABLES = join(import.meta.dirname, "../../lib/locales");
const AREAS = readdirSync(TABLES, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [entry.name] : []));

const rulesOf = (code: Locale): Intl.PluralRules => new Intl.PluralRules(intlTags(code));
/** The languages in which not only the 1 is apart. */
const CODES = locales.map((entry) => entry.code as Locale).filter((code) => new Set([1, 2, 5, 20].map((n) => rulesOf(code).select(n))).size > 2);

type Text = string | PluralForms;

/** Every text of a language, by `area.key`; the main table is `main`. */
async function textsOf(code: Locale): Promise<ReadonlyMap<string, Text>> {
  const found = new Map<string, Text>();
  const walk = (name: string, value: unknown): void => {
    if (typeof value === "string") found.set(name, value);
    else if (typeof value !== "object" || value === null) return;
    else if ("other" in value && typeof value.other === "string") found.set(name, value as PluralForms);
    else for (const [key, inner] of Object.entries(value)) walk(`${name}.${key}`, inner);
  };
  for (const area of ["", ...AREAS]) {
    const file = join(TABLES, area, `${code}.ts`);
    if (!existsSync(file)) continue;
    const table = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Record<string, unknown>;
    for (const value of Object.values(table)) walk(area || "main", value);
  }
  return found;
}

const texts = new Map(await Promise.all((["en", ...CODES] as const).map(async (code) => [code, await textsOf(code)] as const)));
const formsIn = (text: Text): readonly string[] => (typeof text === "string" ? [text] : Object.values(text));

/** A hole, at most two words more, and an English word in the plural. */
const COUNTED = /\{(\w+)\}(?: [a-z-]+){0,2}? (?!(?:is|was|has|this|less|as|its)\b)[a-z-]+[a-rt-z]s\b/gu;
/** The hole holds no number ("{name} asks"), or the word is no noun ("{best} takes"). */
const NOT_COUNTED = /\{(?:name|by|team|tile|site|game|time|cup|ace|lower|played|fee|guarantee|classic|fives|next|last|best)\}(?! different)|\{target\} wins|\{levels\} each/u;

/** Every `area.key {hole}` that puts a number beside a noun without choosing the noun's form by it. */
const COUNTS = [...texts.get("en")!].flatMap(([name, text]) => {
  const holes = formsIn(text).flatMap((form) => [...form.matchAll(COUNTED)].filter(([said]) => !NOT_COUNTED.test(said)).map((hit) => hit[1]!));
  return [...new Set(holes)].filter((hole) => typeof text === "string" || hole !== "count").map((hole) => `${name} {${hole}}`);
});

const DAYS_OF_WEEK = 7;
/** `LEADERBOARD_MIN_GAMES` of the server, as it comes. */
const RANKED_GAMES = 10;
const ROWS = COVERS.filter((above) => above.length === 0).length;
const HANDS = CLASSIC_CONFIG.handSize * 4;
const treeCoins = { price: TREE_STEPS.map(({ price }) => price), coins: TREE_STEPS.map(({ fruit }, step) => fruit - (TREE_STEPS[step - 1]?.fruit ?? 0)) };
const { inviteDays, inviteGames, inviteDaysPlayed, maxFriends, paidDays, paidFriends, hostSteps } = FRIENDS_CONFIG;
const { awayDays, disbandDays, maxMembers, rankedMembers, rejoinDays, requestDays, trustDays, trustGames } = TEAM_CONFIG;
const { LEAGUE_CONFIG, LEAGUE_LEVELS } = league;
const invited = { games: [inviteGames], played: [inviteDaysPlayed], friend: [INVITE_COINS.played], you: [INVITE_COINS.inviter], paid: [paidFriends], days: [paidDays] };
const trusted = { days: [trustDays], games: [trustGames] };

/** The number changes, and in every language the word is the same beside all of them. */
const SAME_WORD: readonly string[] = [
  // "Players: 5", or a short sign ("5 pkt").
  ...["cup.tbStagePlan {players}", "cup.plCount {field}", "cup.ovStageProgress {tables}", "shop.bossPointsMany {count}", "shop.reviewLong {rounds}"],
  ...["reviewClean", "reviewTilesWeak", "reviewTilesStrong", "reviewTimes", "reviewCost", "reviewBidMore", "reviewBidLine"].map((key) => `shop.${key} {points}`),
  // A bid or a tile, and no noun of its own: "a bid of 4 brings more points".
  ...["reviewBidPlaceRight", "reviewBidPlaceBetter", "reviewTilePlaceRight", "reviewTilePlaceBetter"].map((key) => `shop.${key} {more}`),
  // "1 of 3 days", "up to 4 letters", "against 3 bots", "invite 3 friends", "a game of 30 rounds", "up to 10 requests a day", "nobody has 35 rounds": the case is the sentence's, not the number's.
  ...["friends.gamesDone {games}", "friends.daysDone {days}", "friends.untilReward {need}", "friends.rulesInviteEarned {title}", "shop.fromFriends {friends}"],
  ...["teams.lettersFromTo {max}", "league.rulesGame {bots}", "shop.arenaFinish {rounds}", "letters.rulesWho {max}"],
  ...["roundsOf", "tableEmpty", "rulesPlace"].map((key) => `analyst.${key} {need}`)
];

const NUMBERS: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>> = {
  "main.leaderboardNotRankedInfo": { min: [RANKED_GAMES] },
  "main.leaderboardMinGamesInfo": { min: [RANKED_GAMES] },
  "analyst.forAll": { coins: [PUZZLE_COINS] },
  "analyst.paid": { coins: [PUZZLE_COINS] },
  "analyst.rulesPuzzles": { count: [PUZZLE_CONFIG.aDay], coins: [PUZZLE_COINS] },
  "analyst.rulesTitle": { right: [PUZZLE_CONFIG.titleAt] },
  "classic.targetHint": { target: TARGETS },
  "classicTutorial.clock": { seconds: [CLASSIC_CONFIG.turnMs / 1000] },
  "daily.weeklyGoalWinEpic": { rounds: WEEKLY_TASKS.flatMap((task) => ("variant" in task || !("exactRounds" in task) ? [] : [task.exactRounds])) },
  "daily.wheelOdds": { fields: [WHEEL_FIELDS.length] },
  "daily.wheelRingOdds": { average: [averageOfSpin()] },
  "daily.wheelGoldenOdds": { average: [averageOfRing()] },
  "fives.guideDeal": { tiles: [HANDS] },
  "friends.friendsOf": { max: [maxFriends] },
  "friends.yourBonus": { coins: [INVITE_COINS.played] },
  "friends.welcomeCoins": { coins: [INVITE_COINS.joined] },
  "friends.rulesInvite": { days: [inviteDays], welcome: [INVITE_COINS.joined] },
  "friends.rulesInvitePlain": { days: [inviteDays] },
  "friends.rulesInvitePlayed": invited,
  "league.daysDone": { days: [LEAGUE_CONFIG.prizeDays] },
  "league.play": { rounds: [LEAGUE_CONFIG.rounds] },
  "league.prizeForDays": { days: [LEAGUE_CONFIG.prizeDays] },
  "league.rulesWeek": { days: [DAYS_OF_WEEK] },
  "league.rulesGame": { rounds: [LEAGUE_CONFIG.rounds] },
  "league.rulesPoints": { base: [LEAGUE_CONFIG.base] },
  "league.rulesLevels": { levels: [LEAGUE_LEVELS.length] },
  "league.rulesLevelsMove": { safe: [LEAGUE_LEVELS.filter(({ down }) => down === null).length] },
  "league.rulesLevelsAway": { most: [LEAGUE_CONFIG.absenceFalls] },
  "league.rulesGroup": { size: [LEAGUE_CONFIG.groupSize] },
  "league.rulesPrize": { days: [LEAGUE_CONFIG.prizeDays] },
  "leaguePage.lead": { rounds: [LEAGUE_CONFIG.rounds] },
  "letters.reportMeans": { count: [LETTERS_CONFIG.reportedLetters] },
  "letters.rulesWho": { hours: [LETTERS_CONFIG.meetingHours] },
  "letters.rulesKept": { days: [LETTERS_CONFIG.keptDays] },
  "parcels.leagueWeek": { days: [LEAGUE_CONFIG.prizeDays] },
  "pyramid.todayAbout": { tiles: [COVERS.length] },
  "pyramid.coinsLine": { coins: [PYRAMID_CLEAR_COINS] },
  "pyramid.ruleGoal": { tiles: [COVERS.length], rows: [ROWS] },
  "pyramid.ruleDayResult": { coins: [PYRAMID_CLEAR_COINS] },
  "pyramidPage.lead": { tiles: [COVERS.length], rows: [ROWS], pockets: [LEVELS.normal] },
  "shop.sageUsedOther": { count: Array.from({ length: MAX_HINTS_PER_ROUND - 1 }, (_, i) => i + 2) },
  "shop.ticketSilverAbout": { rounds: [BOSS_TICKET_ROUNDS] },
  "shop.ticketObsidianAbout": { rounds: [BOSS_TICKET_ROUNDS], points: [BOSS_TICKETS.obsidian.points] },
  "shop.bossPointsWon": { count: [BOSS_TICKETS.obsidian.points] },
  "shop.titlePuzzles": { right: [PUZZLE_CONFIG.titleAt] },
  "shop.trophyClubHost": { friends: [hostSteps.trophy] },
  "shop.trophyCrystalKeeper": { coins: Object.values(KEEPER_TROPHIES).map(keeperCoins) },
  "teams.membersOf": { max: [maxMembers] },
  "teams.linkTeamAsleep": { days: [awayDays] },
  "teams.createAsk": { coins: [TEAM_PRICE] },
  "teams.charactersOf": { max: [TEAM_CONFIG.reasonLength] },
  "teams.gateDays": { days: [trustDays] },
  "teams.gateGames": { games: [trustGames] },
  "teams.tableEmpty": { members: [rankedMembers] },
  "teams.rulesTeam": { members: [maxMembers], price: [TEAM_PRICE] },
  "teams.rulesJoin": { days: [requestDays] },
  "teams.rulesRequests": { days: [requestDays] },
  "teams.rulesCrystalPays": { members: [maxMembers] },
  "teams.rulesTrophies": { least: [keeperCoins(KEEPER_TROPHIES["trophy.emerald-keeper"])] },
  "teams.rulesWho": trusted,
  "teams.rulesLeader": { days: [awayDays] },
  "teams.rulesLeaveWait": { days: [rejoinDays] },
  "teams.rulesDisband": { days: [disbandDays] },
  "teams.rulesRating": { members: [rankedMembers], days: [awayDays] },
  "teamsPage.lead": { members: [maxMembers] },
  "tree.treeCoinsShort": { price: treeCoins.price },
  "tree.treeAskPlant": { price: [treeCoins.price[0]!], coins: [treeCoins.coins[0]!] },
  "tree.treeAskGrow": treeCoins
};

const LISTED = Object.entries(NUMBERS).flatMap(([name, holes]) => Object.entries(holes).map(([hole, numbers]) => ({ name, hole, numbers })));

/** The forms a number may take, the first by the rules. Latvian writes a noun beside 10 also as beside 2: "10 punktu", "10 punkti". */
const formsOf = (code: Locale, count: number): readonly PluralCategory[] => {
  const form = rulesOf(code).select(count);
  return form === "zero" ? [form, "other"] : [form];
};

/** The words that stand beside a number, up to three, without the little ones that belong to what comes after. */
const wordsAfter = (text: string, hole: string): readonly string[] =>
  [...text.matchAll(new RegExp(`\\{${hole}\\}((?: [\\p{L}'’-]+){1,3})`, "gu"))].flatMap((hit) => hit[1]!.trim().split(" ").filter((word) => word.length > 2));

/** Every word the language's own plural forms put beside `{count}`, with the forms it stands in. */
function wordsByForm(code: Locale): ReadonlyMap<string, ReadonlySet<string>> {
  const known = new Map<string, Set<string>>();
  for (const text of texts.get(code)!.values()) {
    if (typeof text === "string") continue;
    for (const [form, said] of Object.entries(text)) {
      for (const word of wordsAfter(said, "count")) known.set(word, (known.get(word) ?? new Set()).add(form));
    }
  }
  return known;
}

it("knows of every text that puts a number beside a noun and has no plural forms", () => {
  const listed = [...LISTED.map(({ name, hole }) => `${name} {${hole}}`), ...SAME_WORD];
  expect(COUNTS.filter((count) => !listed.includes(count)), "give it plural forms, or say here with which numbers it is shown").toEqual([]);
  expect(listed.filter((count) => !COUNTS.includes(count)), "is no such text any more").toEqual([]);
});

describe.each(CODES)("A number beside a noun, without plural forms: %s", (code) => {
  it("is only ever a number of one form", () => {
    const changing = LISTED.filter(({ numbers }) => new Set(numbers.map((count) => formsOf(code, count)[0])).size !== 1);
    expect(changing.map(({ name, hole }) => `${name} {${hole}}`)).toEqual([]);
  });

  it("has the word of that form", () => {
    const known = wordsByForm(code);
    const wrong = LISTED.flatMap(({ name, hole, numbers }) =>
      formsIn(texts.get(code)!.get(name)!).flatMap((text) =>
        wordsAfter(text, hole).filter((word) => known.has(word) && numbers.some((count) => !formsOf(code, count).some((form) => known.get(word)!.has(form)))).map((word) => `${name}: ${String(numbers)} ${word}`)
      )
    );
    expect(wrong).toEqual([]);
  });
});

it("has the Romanian 'de' between a number from 20 on and its noun, and not before", () => {
  const wrong = LISTED.flatMap(({ name, hole, numbers }) =>
    formsIn(texts.get("ro")!.get(name)!)
      .flatMap((text) => [...text.matchAll(new RegExp(`\\{${hole}\\} (?=\\p{L}{2})(de )?`, "gu"))])
      .filter(([, de]) => numbers.some((count) => (rulesOf("ro").select(count) === "other") !== (de !== undefined)))
      .map(([said]) => `${name}: ${String(numbers)} ${said}`)
  );
  expect(wrong).toEqual([]);
});
