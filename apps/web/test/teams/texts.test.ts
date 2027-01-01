import { CRYSTAL_LEVELS, TEAM_CONFIG, type social } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en as news } from "../../lib/locales/teamNews/en";
import { en as teams } from "../../lib/locales/teams/en";
import { teamNewsMessagesOf, teamNewsTexts } from "../../lib/teams/newsTexts";
import { teamMessagesOf, teamTexts } from "../../lib/teams/texts";
import { intlTags, type Message, type TextParams } from "../../lib/text/translate";

type TeamKey = keyof typeof teams;
type NewsKey = keyof typeof news;
type Messages = Readonly<Record<string, Message>>;
type Say = (key: string, params: TextParams) => string;

interface TextSet {
  readonly name: string;
  readonly en: Messages;
  readonly messagesOf: (locale: Locale) => Messages;
  readonly textsOf: (locale: Locale) => Say;
}
const SETS: readonly TextSet[] = [
  { name: "teams", en: teams, messagesOf: teamMessagesOf, textsOf: (locale) => teamTexts(locale) as Say },
  { name: "teamNews", en: news, messagesOf: teamNewsMessagesOf, textsOf: (locale) => teamNewsTexts(locale) as Say }
];
const CODES = locales.map((entry) => entry.code as Locale);
const CASES = SETS.flatMap((set) => CODES.map((code) => ({ ...set, code })));

const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const holesOf = (text: string): string => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort().join();
const wordsOf = (message: Message): string => formsOf(message).join(" ").replace(/\{\w+\}/gu, "");

/** What stands on a button, a tab or an item of a menu. */
const BUTTONS = [
  "create", "apply", "inviteToTeam", "back", "createThis", "tabChat", "tabCrystal", "bank", "members", "deposit", "take", "request", "history", "showMore",
  "all", "accept", "decline", "approve", "allRequests", "giveCoins", "makeLeader", "remove", "leaveTeam", "tryBonus", "stay", "keepTeam", "disband", "takeBack",
  "invest", "saveTeam", "wear", "worn", "wearOff", "loadAgain"
] as const satisfies readonly TeamKey[];
/** So many signs still stand beside a second button in a window 360 pixels wide. */
const LONGEST_BUTTON = 20;
/** Longest words for narrower places: the button at the end of a team's row, what is wrong with a name or a tag, in one row under its field, and the heads of a table's columns. */
const NARROW = {
  apply: 11, nameSign: 40, nameTwoAlphabets: 34, tagSign: 15, notAllowed: 16, rulesTableCosts: 12, rulesTableDays: 20, rulesTablePays: 22
} as const satisfies Partial<Record<TeamKey, number>>;

const NEWS_PAIR = ["noticesSwitchFirst", "noticesSwitch"] as const satisfies readonly [NewsKey, NewsKey];

/** The words of each kind of line in the team's chat; what a person wrote needs none. */
const LINE_WORDS = {
  text: [], unknown: [],
  created: ["eventCreated"], joined: ["eventJoined"], left: ["eventLeft"], removed: ["eventRemoved"],
  leader: ["eventMadeLeader", "eventNewLeader"],
  request: ["asksFor", "requestApproved", "requestLess", "requestDeclined", "requestCancelled", "requestExpired"],
  granted: ["eventGave", "eventTook"], gaveEach: ["eventGaveEach"], declined: ["eventDeclined"], deposit: ["eventDeposit"], invested: ["eventInvested"],
  level: ["eventLevel", "levelPays", "eventLevelBonus", "eventBonus", "congratulations"],
  disband: ["eventDisband"], kept: ["eventKept", "eventDisbandOff"], renamed: ["eventChanged"]
} as const satisfies Record<social.TeamLineKind, readonly string[]>;

/** What is said of the crystal: beside it and in its window, by its lamps, as it pays and grows, in the lists, the rules and the presentation. */
const CRYSTAL = [
  "tabCrystal", "contributions", "invest", "investTitle", "doInvest", "staysForGood", "crystalTakes", "investPaused", "investCloses", "refusedFinished",
  "level", "toLevel", "coinsAhead", "daysPlayed", "daysMissing", "nextPays", "highestLevel", "playedToday", "playedTodayOnly", "lampOn", "lampOff",
  "crystalPaid", "yourGameAdded", "moveCrystal", "eventInvested", "eventLevel", "levelPays", "crystalBack",
  "inTheCrystal", "leaveInvested", "leaveAgain", "removeInvested", "disbandCrystal",
  "showCrystal", "showCrystalMore", "showCrystalLevel",
  "rulesCrystal", "rulesCrystalPays", "rulesCrystalCounts", "rulesCrystalDays", "rulesBack", "rulesTrophies", "rulesCrest", "rulesLevelTable", "rulesTableCosts", "rulesTableDays", "rulesTablePays",
  "rulesWhoTitle", "rulesLeaveRemoved", "rulesLeaveLast", "rulesDisband"
] as const satisfies readonly TeamKey[];
const CRYSTAL_NEWS = ["invested", "eventLevel", "nextPays", "levelPays"] as const satisfies readonly NewsKey[];
/** The word for a bonus in all languages, and the hole for the name of one; no Latvian crest (ģerbonis). */
const BONUS = /(?<!ģer)b[oó]+n[iu]|бон[уі]|privalum/iu;
/** So many signs have room in the two lines of a notice, beside the crest. */
const LONGEST_NOTICE = 56;
/** And so many in the one row under a name, beside a sum of some millions. */
const LONGEST_BESIDE_COINS = 27;
/** And in the one row under a name alone. */
const LONGEST_UNDER_NAME = 32;

const NAME = "W".repeat(24);
const TEAM = "W".repeat(TEAM_CONFIG.nameLength.max);
/** The longest names, the largest numbers and the longest words a text is ever given. */
const LARGEST: TextParams = {
  name: NAME, by: NAME, team: TEAM, bonus: "Crystal Nameplate", classic: "Classic Domino", fives: "All Fives", game: "Domino Poker", reason: "W".repeat(TEAM_CONFIG.reasonLength),
  coins: 2_000_000_000, price: 10_000_000, missing: 2_000_000_000, now: 1_000_000, before: 1_000_000,
  max: TEAM_CONFIG.reasonLength, min: TEAM_CONFIG.nameLength.min, used: TEAM_CONFIG.reasonLength, members: TEAM_CONFIG.maxMembers, online: TEAM_CONFIG.maxMembers,
  played: TEAM_CONFIG.maxMembers, done: TEAM_CONFIG.trustGames, days: TEAM_CONFIG.requestDays, games: TEAM_CONFIG.trustGames,
  level: CRYSTAL_LEVELS.length, levels: CRYSTAL_LEVELS.length, next: CRYSTAL_LEVELS.length, first: 21, second: 20, last: CRYSTAL_LEVELS.length,
  least: 960_000, more: 3_970_000, one: "46%", each: "6%", emerald: "Emerald Keeper", sapphire: "Sapphire Keeper",
  clock: "00:00", when: "31.12.2026, 23:59", tile: "5-3", nth: 7
};

describe.each(CASES)("the words of $name: $code", ({ en, messagesOf, textsOf, code }) => {
  const keys = Object.keys(en);
  const messages = messagesOf(code);
  const say = textsOf(code);

  it("has the English keys, and every form of a text has the holes of the English one", () => {
    expect(Object.keys(messages).sort()).toEqual([...keys].sort());
    for (const key of keys) {
      expect(typeof messages[key], key).toBe(typeof en[key]);
      for (const text of formsOf(messages[key]!)) expect(holesOf(text), key).toBe(holesOf(formsOf(en[key]!)[0]!));
    }
  });

  it("writes every number itself: no digit, no plus, no stray brace, nothing empty", () => {
    for (const key of keys) {
      for (const text of formsOf(messages[key]!)) expect(text.trim(), key).not.toBe("");
      expect(wordsOf(messages[key]!), key).not.toMatch(/[\p{N}+{}]/u);
    }
  });

  it("has a form for every number of days, requests and messages", () => {
    const rules = new Intl.PluralRules(intlTags(code));
    for (const key of keys.filter((one) => typeof en[one] !== "string")) {
      for (let count = 0; count <= 200; count++) expect(messages[key], `${key}, ${count}`).toHaveProperty(rules.select(count));
    }
  });

  it("is whole with the longest names and the largest numbers", () => {
    for (const key of keys) {
      const text = say(key, { ...LARGEST, count: 200 });
      expect(text, key).not.toMatch(/[{}]/u);
      if (holesOf(formsOf(en[key]!)[0]!).includes("{team}")) expect(text, key).toContain(TEAM);
    }
  });

  it("leaves the names Teams and UTC as they are", () => {
    for (const name of ["Teams", "UTC"]) {
      const named = keys.filter((key) => wordsOf(en[key]!).includes(name));
      for (const key of named) for (const text of formsOf(messages[key]!)) expect(text, key).toContain(name);
    }
  });

  if (code !== "en") it("is translated: its texts are not the English ones", () => {
    const same = keys.filter((key) => JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    expect(same.length, `still English: ${same.join(", ")}`).toBeLessThanOrEqual(keys.length * 0.06);
  });
});

describe.each(CODES)("the words of teams: %s", (code) => {
  const messages = teamMessagesOf(code);

  it("keeps its buttons short", () => {
    for (const key of BUTTONS) expect([...messages[key]].length, `${key}: ${messages[key]}`).toBeLessThanOrEqual(LONGEST_BUTTON);
  });

  it("keeps short what stands in a narrow place", () => {
    for (const [key, longest] of Object.entries(NARROW) as [keyof typeof NARROW, number][]) expect([...messages[key]].length, `${key}: ${messages[key]}`).toBeLessThanOrEqual(longest);
    // On the button at the end of a team's row, as long as one waits.
    expect([...teamTexts(code)("applyIn", { count: TEAM_CONFIG.rejoinDays })].length).toBeLessThanOrEqual(18);
  });

  it("parts the large titles of the presentation in two", () => {
    for (const key of ["showCrest", "showBank", "showCrystal", "showBonuses", "showRank"] as const) expect(messages[key].split("|").map((part) => part.trim() !== ""), key).toEqual([true, true]);
  });

  it("says something else where more is still to come", () => {
    expect(teamNewsMessagesOf(code)[NEWS_PAIR[0]]).not.toBe(teamNewsMessagesOf(code)[NEWS_PAIR[1]]);
  });

  it("tells of the crystal in the same words in the chat and in the notice over the game", () => {
    const notice = teamNewsMessagesOf(code);
    const calmly = (text: string): string => text.replace(/[¡!]/gu, "").trim();
    expect([notice.invested, notice.eventLevel, notice.nextPays, notice.levelPays]).toEqual([messages.eventInvested, calmly(messages.eventLevel), messages.nextPays, messages.levelPays]);
    const t = teamNewsTexts(code);
    const longest = [t("levelPays", { level: CRYSTAL_LEVELS.length, now: 1_000_000, before: 1_000_000 }), t("nextPays", { next: 1, coins: CRYSTAL_LEVELS[0]!.income })];
    for (const text of longest) expect([...text].length, text).toBeLessThanOrEqual(LONGEST_NOTICE);
    expect([...wordsOf(notice.invested)].length, notice.invested).toBeLessThanOrEqual(LONGEST_BESIDE_COINS);
  });

  it("tells in one row who has sent a letter, and how many have come", () => {
    const { sentLetter, newLetters, newOfAll } = teamNewsMessagesOf(code);
    for (const text of [sentLetter, ...formsOf(newLetters), ...formsOf(newOfAll)].map(wordsOf)) expect([...text.trim()].length, text).toBeLessThanOrEqual(LONGEST_UNDER_NAME);
  });

  it("speaks of no bonus where it speaks of the crystal alone", () => {
    const notice = teamNewsMessagesOf(code);
    expect(messages.rulesBonusesTitle).toMatch(BONUS);
    for (const text of [...CRYSTAL.map((key) => messages[key]), ...CRYSTAL_NEWS.map((key) => notice[key])]) expect(formsOf(text).join(" ")).not.toMatch(BONUS);
  });

  it("has words for every kind of line in the team's chat", () => {
    for (const [kind, keys] of Object.entries(LINE_WORDS)) for (const key of keys) expect(messages, kind).toHaveProperty(key);
  });
});
