import { ANALYST_CONFIG, PUZZLE_COINS, PUZZLE_CONFIG } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { analystMessagesOf, analystTexts } from "../../lib/analyst/texts";
import { cupMessagesOf } from "../../lib/cup/texts";
import { dailyMessagesOf } from "../../lib/daily/texts";
import { locales, type Locale } from "../../lib/i18n";
import { leagueMessagesOf } from "../../lib/league/texts";
import { en } from "../../lib/locales/analyst/en";
import { pyramidMessagesOf } from "../../lib/pyramid/texts";
import { shopTexts } from "../../lib/store/texts";
import { intlTags, type Message, type TextParams } from "../../lib/text/translate";

type Key = keyof typeof en;
const KEYS = Object.keys(en) as Key[];
const CODES = locales.map((entry) => entry.code as Locale);

const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const holesOf = (text: string): string => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort().join();
const wordsOf = (message: Message): string => formsOf(message).join(" ").replace(/\{\w+\}/gu, "");
const lengthOf = (text: string): number => [...text].length;

/** So many signs at the most, in the places that are narrow in a window 360 pixels wide. */
const LONGEST = {
  thisWeek: 18, lastWeek: 18, roundsOf: 22, yourBid: 14, youHave: 9, youLead: 14,
  left: 9, opposite: 11, right: 9, yours: 9, next: 24, practice: 14
} as const satisfies Partial<Record<Key, number>>;

/** The largest numbers and the longest words a text is ever given. */
const LARGEST: TextParams = {
  time: "6d 23h", done: ANALYST_CONFIG.leastRounds - 1, need: ANALYST_CONFIG.leastRounds, count: PUZZLE_CONFIG.aDay,
  coins: PUZZLE_COINS, right: 1_098, all: 1_100, share: "100%", clock: "00:00"
};

describe.each(CODES)("the words of the Analyst's ranking and of the puzzles: %s", (code) => {
  const messages = analystMessagesOf(code);
  const say = analystTexts(code) as (key: Key, params: TextParams) => string;
  const tab = dailyMessagesOf(code).dailyTabPuzzles;

  it("has the English keys, and every form of a text has the holes of the English one", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(typeof messages[key], key).toBe(typeof en[key]);
      for (const text of formsOf(messages[key])) expect(holesOf(text), key).toBe(holesOf(formsOf(en[key])[0]!));
    }
  });

  it("writes every number itself: no digit, no stray brace, nothing empty", () => {
    for (const key of KEYS) {
      for (const text of formsOf(messages[key])) expect(text.trim(), key).not.toBe("");
      expect(wordsOf(messages[key]), key).not.toMatch(/[\p{N}{}]/u);
    }
  });

  it("has a form for every number of days", () => {
    const rules = new Intl.PluralRules(intlTags(code));
    for (let count = 0; count <= 1_100; count++) expect(messages.bestRun, String(count)).toHaveProperty(rules.select(count));
  });

  it("is whole with the largest numbers and the longest words", () => {
    for (const key of KEYS) expect(say(key, LARGEST), key).not.toMatch(/[{}]/u);
    expect(say("question", {})).toBe(messages.question);
  });

  it("keeps short what stands on a button or in a narrow place", () => {
    for (const [key, longest] of Object.entries(LONGEST) as [Key, number][]) {
      const text = say(key, LARGEST);
      expect(lengthOf(text), `${key}: ${text}`).toBeLessThanOrEqual(longest);
    }
    expect(lengthOf(tab), tab).toBeLessThanOrEqual(11);
  });

  it("has one name for one thing, as the review, the pyramid and the tournament have it", () => {
    const review = shopTexts(code);
    expect(messages.rounds).toBe(review("reviewRounds"));
    expect(messages.lost).toBe(review("reviewLostCol"));
    expect(messages.practice).toBe(pyramidMessagesOf(code).practice);
    expect(messages.tabPlayers).toBe(cupMessagesOf(code).tabPlayers);
    expect(messages.rules).toBe(cupMessagesOf(code).tabRules);
    expect(messages.counting).toBe(leagueMessagesOf(code).counting);
    // The first letters: the end of the word changes in a sentence.
    expect(messages.rulesBest.toLowerCase()).toContain(messages.practice.toLowerCase().slice(0, 5));
    const puzzle = tab.toLowerCase().slice(0, 4);
    for (const key of ["next", "newIn", "logIn", "alreadyAnswered", "loadFailed"] as const) expect(messages[key].toLowerCase(), key).toContain(puzzle);
  });

  it("does not call the puzzles as the tasks beside them", () => {
    expect(tab).not.toBe(dailyMessagesOf(code).dailyTabTasks);
  });

  it("tells the side from a right answer, and the three players apart", () => {
    expect(new Set([messages.left, messages.opposite, messages.right, messages.wasWrong]).size).toBe(4);
    if (code !== "en") expect(messages.right.toLowerCase()).not.toBe(messages.wasRight.toLowerCase());
  });

  it("leaves names as they are", () => {
    expect(messages.tabAnalyst).toBe("Analyst");
    expect(messages.rulesRanking).toContain("Match Analyst");
    expect(messages.rulesRanking).toContain("Domino Poker");
    for (const key of ["rulesWeek", "rulesPuzzles"] as const) expect(messages[key], key).toMatch(/UTC.*\{clock\}|\{clock\}.*UTC/u);
  });

  if (code !== "en") it("is translated: its texts are not the English ones", () => {
    const same = KEYS.filter((key) => key !== "tabAnalyst" && JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    expect(same, `still English: ${same.join(", ")}`).toEqual([]);
  });
});
