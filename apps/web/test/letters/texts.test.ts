import { LETTERS_CONFIG } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { friendMessagesOf } from "../../lib/friends/texts";
import { locales, type Locale } from "../../lib/i18n";
import { letterMessagesOf, letterTexts } from "../../lib/letters/texts";
import { en } from "../../lib/locales/letters/en";
import { teamMessagesOf } from "../../lib/teams/texts";
import { intlTags, type Message, type TextParams } from "../../lib/text/translate";

type Key = keyof typeof en;
const KEYS = Object.keys(en) as Key[];
const CODES = locales.map((entry) => entry.code as Locale);

const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const holesOf = (text: string): string => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort().join();
const wordsOf = (message: Message): string => formsOf(message).join(" ").replace(/\{\w+\}/gu, "");

/** So many signs at the most: a tab or a button, and the three choices that share one row, in a window 360 pixels wide. */
const LONGEST = {
  tab: 16, requests: 16, message: 16, accept: 16, decline: 16, block: 18, unblock: 18, report: 18, allLetters: 24, everybody: 11, friends: 11, nobody: 11
} as const satisfies Partial<Record<Key, number>>;

/** One thing has one name, here and in the window's other tab. */
const AS_FRIENDS = {
  accept: "accept", decline: "decline", block: "block", unblock: "unblock", more: "more", friends: "tabFriends", failed: "failed", tooFast: "tooFast", noConnection: "noConnection"
} as const satisfies Partial<Record<Key, string>>;

const NAME = "W".repeat(24);
/** The longest name and the largest numbers a text is ever given. */
const LARGEST: TextParams = { name: NAME, text: "W".repeat(LETTERS_CONFIG.letterLength), hours: LETTERS_CONFIG.meetingHours, days: LETTERS_CONFIG.keptDays, max: LETTERS_CONFIG.strangersADay, count: 200 };

describe.each(CODES)("the words of letters: %s", (code) => {
  const messages = letterMessagesOf(code);
  const say = letterTexts(code) as (key: Key, params: TextParams) => string;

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

  it("has a form for every number of new letters", () => {
    const rules = new Intl.PluralRules(intlTags(code));
    for (const key of KEYS.filter((one) => typeof en[one] !== "string")) {
      for (let count = 0; count <= 200; count++) expect(messages[key], `${key}, ${count}`).toHaveProperty(rules.select(count));
    }
  });

  it("is whole with the longest name and the largest numbers", () => {
    for (const key of KEYS) {
      const text = say(key, LARGEST);
      expect(text, key).not.toMatch(/[{}]/u);
      if (holesOf(formsOf(en[key])[0]!).includes("{name}")) expect(text, key).toContain(NAME);
    }
    expect(say("tab", {})).toBe(messages.tab);
  });

  it("keeps short what stands on a tab or a button", () => {
    for (const [key, longest] of Object.entries(LONGEST) as [keyof typeof LONGEST, number][]) {
      expect([...messages[key]].length, `${key}: ${messages[key]}`).toBeLessThanOrEqual(longest);
    }
  });

  it("has one name for one thing, as friends and teams have it", () => {
    const friends = friendMessagesOf(code);
    for (const [mine, theirs] of Object.entries(AS_FRIENDS) as [keyof typeof AS_FRIENDS, keyof typeof friends][]) expect(messages[mine], mine).toBe(friends[theirs]);
    expect(messages.requests).toBe(teamMessagesOf(code).requests);
    expect(friends.title.toLowerCase()).toContain(messages.tab.toLowerCase());
  });

  it("does not let a refusal tell of a block or of a no", () => {
    const friends = friendMessagesOf(code);
    for (const key of ["closed", "waits", "notAllowed"] as const) {
      for (const word of [friends.block, friends.decline]) expect(messages[key].toLowerCase(), key).not.toContain(word.toLowerCase());
    }
  });

  if (code !== "en") it("is translated: its texts are not the English ones", () => {
    const same = KEYS.filter((key) => JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    expect(same.length, `still English: ${same.join(", ")}`).toBeLessThanOrEqual(KEYS.length * 0.06);
  });
});
