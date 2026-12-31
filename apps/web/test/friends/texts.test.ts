import { FRIENDS_CONFIG, INVITE_COINS, MAX_ENTRY_FEE } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { friendMessagesOf, friendTexts } from "../../lib/friends/texts";
import { locales, type Locale } from "../../lib/i18n";
import { leagueMessagesOf } from "../../lib/league/texts";
import { en } from "../../lib/locales/friends/en";
import { intlTags, type Message, type TextParams } from "../../lib/text/translate";

type Key = keyof typeof en;
const KEYS = Object.keys(en) as Key[];
const CODES = locales.map((entry) => entry.code as Locale);

const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const holesOf = (text: string): string => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort().join();
const wordsOf = (message: Message): string => formsOf(message).join(" ").replace(/\{\w+\}/gu, "");

/** What stands on a button, a tab or an item of a menu. */
const BUTTONS = [
  "invite", "share", "openRooms", "playBots", "toLobby", "titleFirst", "tabFriends", "ask", "accept", "decline",
  "callFriend", "called", "remove", "block", "unblock", "add", "asked", "areFriends", "shareOwn"
] as const satisfies readonly Key[];
/** So many signs still stand in one row of a window 360 pixels wide. */
const LONGEST_BUTTON = 24;

/** A text for now, and the one that also speaks of what is still to come. */
const PAIRS = [
  ["titleFirst", "title"], ["blockMeansFirst", "blockMeans"], ["rulesFirst", "rules"], ["rulesInvitePlayedFirst", "rulesInvitePlayed"]
] as const satisfies readonly (readonly [Key, Key])[];

const NAME = "W".repeat(24);
/** The longest name and the largest numbers a text is ever given. */
const LARGEST: TextParams = {
  name: NAME, team: NAME, game: "Domino Poker", have: FRIENDS_CONFIG.maxFriends, max: FRIENDS_CONFIG.maxFriends, need: FRIENDS_CONFIG.hostSteps.trophy,
  taken: 3, seats: 4, done: FRIENDS_CONFIG.inviteGames, games: FRIENDS_CONFIG.inviteGames, played: FRIENDS_CONFIG.inviteDaysPlayed, days: FRIENDS_CONFIG.inviteDays,
  purse: MAX_ENTRY_FEE - 1, paid: FRIENDS_CONFIG.paidFriends, coins: INVITE_COINS.inviter, welcome: INVITE_COINS.joined, friend: INVITE_COINS.played, you: INVITE_COINS.inviter,
  ...FRIENDS_CONFIG.hostSteps
};

describe.each(CODES)("the words of friends and links: %s", (code) => {
  const messages = friendMessagesOf(code);
  const say = friendTexts(code) as (key: Key, params: TextParams) => string;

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

  // From a million on some languages have a form of their own; `other` stands in for it, as everywhere in the game.
  it("has a form for every fee, and for every number of friends that brings a reward", () => {
    const rules = new Intl.PluralRules(intlTags(code));
    const fees = [...Array.from({ length: 200 }, (_, nth) => nth + 1), 5_000];
    for (const [key, counts] of [["tableFee", fees], ["tableTooDear", fees], ["rewardCame", Object.values(FRIENDS_CONFIG.hostSteps)]] as const) {
      for (const count of counts) expect(messages[key], `${key}, ${count}`).toHaveProperty(rules.select(count));
    }
  });

  it("is whole with the longest name and the largest numbers", () => {
    for (const key of KEYS) {
      const text = say(key, { ...LARGEST, count: MAX_ENTRY_FEE });
      expect(text, key).not.toMatch(/[{}]/u);
      if (holesOf(formsOf(en[key])[0]!).includes("{name}")) expect(text, key).toContain(NAME);
    }
  });

  it("calls the league as the league does", () => {
    expect(messages.league).toBe(leagueMessagesOf(code).title);
  });

  it("keeps its buttons short", () => {
    for (const key of BUTTONS) expect([...messages[key]].length, `${key}: ${messages[key]}`).toBeLessThanOrEqual(LONGEST_BUTTON);
  });

  it("says something else where more is still to come", () => {
    for (const [now, later] of PAIRS) expect(messages[now], now).not.toBe(messages[later]);
  });

  if (code !== "en") it("is translated: its texts are not the English ones", () => {
    const same = KEYS.filter((key) => JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    expect(same.length, `still English: ${same.join(", ")}`).toBeLessThanOrEqual(KEYS.length * 0.06);
  });
});
