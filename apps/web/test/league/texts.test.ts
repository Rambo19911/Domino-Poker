import { league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupMessagesOf } from "../../lib/cup/texts";
import { locales, type Locale } from "../../lib/i18n";
import { leagueMessagesOf, leagueTexts } from "../../lib/league/texts";
import { en } from "../../lib/locales/league/en";
import { shopTexts } from "../../lib/store/texts";
import { teamMessagesOf } from "../../lib/teams/texts";
import { intlTags, type Message, type TextParams } from "../../lib/text/translate";

type Key = keyof typeof en;
const KEYS = Object.keys(en) as Key[];
const CODES = locales.map((entry) => entry.code as Locale);
const { LEAGUE_CONFIG, LEAGUE_LEVELS, RATING_CONFIG } = league;

const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const holesOf = (text: string): string => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort().join();
const wordsOf = (message: Message): string => formsOf(message).join(" ").replace(/\{\w+\}/gu, "");

/** So many signs at the most, in the places that are narrow in a window 360 pixels wide. */
const LONGEST = {
  // Under the button in the lobby, the two marks under the bar, beside a bot's name, over the two columns of points.
  sign: 10, markStay: 10, markUp: 6, bot: 8, today: 8, week: 7,
  play: 27, goOn: 20, playHere: 14, stay: 12, leave: 10, skip: 14
} as const satisfies Partial<Record<Key, number>>;

/** What the league calls as the teams do. */
const SAME = { level: "level", highest: "highestLevel", rating: "rating", stay: "stay", failed: "failed" } as const satisfies Partial<Record<Key, string>>;

/** The largest numbers and the longest words a text is ever given. */
const LARGEST: TextParams = {
  tile: "0-0", lowest: "2-2", place: "25.", time: "6d 23h", level: LEAGUE_LEVELS.length, levels: LEAGUE_LEVELS.length, from: LEAGUE_LEVELS.length, to: LEAGUE_LEVELS.length,
  best: LEAGUE_LEVELS.length, people: LEAGUE_CONFIG.groupSize, size: LEAGUE_CONFIG.groupSize, many: LEAGUE_CONFIG.limitedFrom, missing: 1_050, points: 2_450,
  done: LEAGUE_CONFIG.prizeDays, days: LEAGUE_CONFIG.prizeDays, day: "Wednesday", round: LEAGUE_CONFIG.rounds, rounds: LEAGUE_CONFIG.rounds, bots: LEAGUE_CONFIG.bots,
  base: LEAGUE_CONFIG.base, mine: -105, club: 735, bot: "Medium", weaker: "Medium", stronger: "Epic", rating: 1_400, change: "+40", coins: 50_000, clock: "00:00",
  game: "Domino Poker", most: LEAGUE_CONFIG.absenceFalls, safe: 2, highest: "0-0", sage: "The Sage", lightning: "Lightning", eye: "Crystal Eye",
  start: RATING_CONFIG.start, limit: RATING_CONFIG.weekLimit
};

describe.each(CODES)("the words of the league: %s", (code) => {
  const messages = leagueMessagesOf(code);
  const say = leagueTexts(code) as (key: Key, params: TextParams) => string;

  it("has the English keys, and every form of a text has the holes of the English one", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(typeof messages[key], key).toBe(typeof en[key]);
      for (const text of formsOf(messages[key])) expect(holesOf(text), key).toBe(holesOf(formsOf(en[key])[0]!));
    }
  });

  it("writes every number itself: no digit, no plus, no stray brace, nothing empty", () => {
    for (const key of KEYS) {
      for (const text of formsOf(messages[key])) expect(text.trim(), key).not.toBe("");
      expect(wordsOf(messages[key]), key).not.toMatch(/[\p{N}+{}]/u);
    }
  });

  it("has a form for every number of points and of weeks", () => {
    const rules = new Intl.PluralRules(intlTags(code));
    for (const key of KEYS.filter((one) => typeof en[one] !== "string")) {
      for (let count = 0; count <= 2_500; count++) expect(messages[key], `${key}, ${count}`).toHaveProperty(rules.select(count));
    }
  });

  it("is whole with the largest numbers and the longest words", () => {
    for (const key of KEYS) expect(say(key, { ...LARGEST, count: 2_450 }), key).not.toMatch(/[{}]/u);
    expect(say("title", {})).toBe(messages.title);
  });

  it("keeps short what stands on a button or in a narrow place", () => {
    for (const [key, longest] of Object.entries(LONGEST) as [Key, number][]) {
      const text = say(key, LARGEST);
      expect([...text].length, `${key}: ${text}`).toBeLessThanOrEqual(longest);
    }
  });

  it("has one name for one thing, as the teams and the tournament have it", () => {
    const teams = teamMessagesOf(code);
    const cup = cupMessagesOf(code);
    for (const [mine, theirs] of Object.entries(SAME) as [keyof typeof SAME, keyof typeof teams][]) expect(messages[mine], mine).toBe(teams[theirs]);
    expect(messages.bot.toLowerCase()).toBe(cup.botLabel.toLowerCase());
    expect(messages.title).not.toBe(cup.title);
  });

  it("leaves names as they are", () => {
    expect(messages.firstTop).toContain("League Champion");
    for (const key of KEYS.filter((one) => wordsOf(en[one]).includes("UTC"))) expect(wordsOf(messages[key]), key).toContain("UTC");
  });

  if (code !== "en") it("is translated: its texts are not the English ones", () => {
    const same = KEYS.filter((key) => JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    // Dutch has the most of them: level, week, rating and bot are its words too.
    expect(same.length, `still English: ${same.join(", ")}`).toBeLessThanOrEqual(KEYS.length * 0.08);
    expect(shopTexts(code)("trophyLeagueChampion")).not.toBe(shopTexts("en")("trophyLeagueChampion"));
  });
});
