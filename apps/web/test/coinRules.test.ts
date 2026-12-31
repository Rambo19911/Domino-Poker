import { CRYSTAL_BACK, CRYSTAL_LEVELS, FRIENDS_CONFIG, INVITE_COINS, league, leagueReward, PUZZLE_COINS, PUZZLE_CONFIG, TEAM_PRICE } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { dailyTexts } from "../lib/daily/texts";
import { friendTexts } from "../lib/friends/texts";
import { getAppStrings, locales } from "../lib/i18n";
import { leagueTexts } from "../lib/league/texts";
import { en } from "../lib/locales/en";
import { lv } from "../lib/locales/lv";
import { getMpRulesDoc } from "../lib/mpRulesContent";
import { getAbout } from "../lib/publicContent";
import { getSpRulesSections } from "../lib/rulesContent";
import { INDEXED_LOCALES } from "../lib/site";
import { teamMessagesOf } from "../lib/teams/texts";
import { formatList, formatNumber } from "../lib/text/format";
import { LEAGUE } from "./league/word";

/** Saplacina MP noteikumu dokumentu vienā teksta virknē (sekciju + bloku meklēšanai). */
function flattenMpRules(localeCode: string): string {
  const doc = getMpRulesDoc(localeCode);
  const parts: string[] = [...doc.intro];
  for (const section of doc.sections) {
    parts.push(section.title);
    for (const block of section.blocks) {
      if (typeof block === "string") parts.push(block);
      else parts.push(...block.list);
    }
  }
  return parts.join("\n");
}

describe("i18n parity (Phase 5)", () => {
  it("en and lv have an identical set of keys", () => {
    expect(Object.keys(lv).sort()).toEqual(Object.keys(en).sort());
  });

  it("every value is a non-empty string in both locales", () => {
    for (const locale of [en, lv]) {
      for (const [key, value] of Object.entries(locale)) {
        expect(typeof value, key).toBe("string");
        expect((value as string).trim().length, key).toBeGreaterThan(0);
      }
    }
  });
});

describe("Gold-coin rules content (Phase 5)", () => {
  it("the main rules carry the gold-coin keys with the 5000 bonus + SP rewards", () => {
    for (const locale of [en, lv]) {
      expect(locale.rulesCoinsTitle.trim().length).toBeGreaterThan(0);
      expect(locale.rulesCoinsIntro).toContain("5000");
      // SP balvas pa grūtībai: 50 / 100 / 300.
      for (const amount of ["50", "100", "300"]) {
        expect(locale.rulesCoinsSpBody).toContain(amount);
      }
    }
  });

  it("the MP rules include a gold-coin section in both locales (entry fee, refund, 70/30 pot)", () => {
    for (const code of ["en", "lv"]) {
      const doc = getMpRulesDoc(code);
      const hasCoinSection = doc.sections.some((s) => /gold|zelta/i.test(s.title));
      expect(hasCoinSection, code).toBe(true);
      const text = flattenMpRules(code);
      // MP-specifiskie akcenti: pods 70/30 starp top-2 reģistrētajiem.
      expect(text).toContain("70%");
      expect(text).toContain("30%");
    }
  });

  it.each(locales.map(({ code }) => code))("the main rules say what a friend brings who comes by a link, and when: %s", (code) => {
    const labels = getAppStrings(code);
    const coins = getSpRulesSections(labels).find(({ title }) => title === labels.rulesCoinsTitle)?.body;
    expect(coins).toContain(labels.rulesCoinsInvite);
    const { inviteGames, inviteDaysPlayed, paidFriends, paidDays } = FRIENDS_CONFIG;
    for (const number of [...Object.values(INVITE_COINS), inviteGames, inviteDaysPlayed, paidFriends, paidDays]) {
      expect(labels.rulesCoinsInvite).toMatch(new RegExp(`(?<!\\d)${formatNumber(code, number).replace(".", "\\.")}(?!\\d)`, "u"));
    }
  });

  it.each(locales.map(({ code }) => code))("a game of the league counts for that as one online does: %s", (code) => {
    expect(getAppStrings(code).rulesCoinsInvite).toMatch(LEAGUE);
    expect(friendTexts(code)("onlineDone"), "in the list of what a friend has yet to do").toMatch(LEAGUE);
  });

  it.each(locales.map(({ code }) => code))("the main rules say what the league pays, from its lowest level to its highest, and for how many days: %s", (code) => {
    const labels = getAppStrings(code);
    const coins = getSpRulesSections(labels).find(({ title }) => title === labels.rulesCoinsTitle)?.body;
    expect(coins).toContain(labels.rulesCoinsLeague);
    // Without its last letters: a language can bend its end.
    expect(labels.rulesCoinsLeague.toLowerCase()).toContain(leagueTexts(code)("title").slice(0, -2).toLowerCase());
    const [lowest, highest] = [leagueReward(1), leagueReward(league.LEAGUE_LEVELS.length)];
    for (const number of [lowest, highest, league.LEAGUE_CONFIG.prizeDays]) {
      expect(labels.rulesCoinsLeague).toMatch(new RegExp(`(?<!\\d)${formatNumber(code, number).replace(".", "\\.")}(?!\\d)`, "u"));
    }
  });

  it.each(locales.map(({ code }) => code))("the main rules say where the puzzles of the day are, and what all of them bring together: %s", (code) => {
    const labels = getAppStrings(code);
    const coins = getSpRulesSections(labels).find(({ title }) => title === labels.rulesCoinsTitle)?.body;
    expect(coins).toContain(labels.rulesCoinsPuzzles);
    expect(labels.rulesCoinsPuzzles).toMatch(new RegExp(`(?<!\\d)${formatNumber(code, PUZZLE_COINS).replace(".", "\\.")}(?!\\d)`, "u"));
    // Without their last letters: a language can bend their ends.
    for (const name of [dailyTexts(code)("dailyTitle"), dailyTexts(code)("dailyTabPuzzles")]) expect(labels.rulesCoinsPuzzles.toLowerCase()).toContain(name.slice(0, 4).toLowerCase());
  });

  it("the main rules say that the puzzles pay for right and wrong answers alike, once all are given, and that practice pays nothing", () => {
    expect(en.rulesCoinsPuzzles).toMatch(/three puzzles.*all three are answered.*right or wrong\. Practice brings no coins\./u);
    // The word is in the texts.
    expect(PUZZLE_CONFIG.aDay).toBe(3);
  });

  it("the coins for a friend come as gifts, and are there once a gift is opened", () => {
    expect(en.rulesCoinsInvite).toMatch(/gift.*open/iu);
    expect(lv.rulesCoinsInvite).toMatch(/dāvan.*atver/iu);
  });

  it.each(locales.map(({ code }) => code))("the main rules say what creating a team costs: %s", (code) => {
    const labels = getAppStrings(code);
    const coins = getSpRulesSections(labels).find(({ title }) => title === labels.rulesCoinsTitle)?.body;
    expect(coins).toContain(labels.rulesCoinsTeam);
    expect(labels.rulesCoinsTeam).toContain(formatNumber(code, TEAM_PRICE));
  });

  it.each(locales.map(({ code }) => code))("the main rules tell of the crystal of a team, and leave its numbers to the rules of Teams: %s", (code) => {
    const { rulesCoinsTeam } = getAppStrings(code);
    // By its first letters: a language can bend its end.
    expect(rulesCoinsTeam.toLowerCase()).toContain(teamMessagesOf(code).tabCrystal.slice(0, 5).toLowerCase());
    expect(rulesCoinsTeam).toContain("Teams");
    expect(rulesCoinsTeam.replace(formatNumber(code, TEAM_PRICE), "")).not.toMatch(/[\p{N}{}]/u);
  });

  it("the main rules say what the crystal pays and gives back, and that what is invested stays in it", () => {
    expect(en.rulesCoinsTeam).toMatch(/pays into the bank for each day.*gets a tenth of their own investment back as a gift.*What you invest stays in the crystal, even if you leave/u);
    expect(lv.rulesCoinsTeam).toMatch(/dienu.*desmito daļu.*paliek kristālā, pat ja/u);
    // The word is in the texts.
    expect(CRYSTAL_BACK.percent).toBe(10);
  });

  it("the main rules say after that what its highest levels open, and that no Store sells it", () => {
    expect(en.rulesCoinsTeam).toMatch(/as a gift\. Its highest levels open bonuses for all members, which are not sold in the Store\. What you invest stays/u);
    expect(lv.rulesCoinsTeam).toMatch(/ieguldījuma\. Tā augstākie līmeņi atver visiem dalībniekiem bonusus, ko veikalā nepārdod\. Tas, ko ieguldi/u);
    const sentences = locales.map(({ code }) => [code, getAppStrings(code).rulesCoinsTeam.split(/(?<=[.!?]) (?=\D)/u).length]);
    expect(sentences).toEqual(locales.map(({ code }) => [code, 9]));
  });

  it.each(locales.map(({ code }) => code))("the rules of multiplayer say which two things open a tile of another player, and promise nowhere that none is ever sent: %s", (code) => {
    const { sections } = getMpRulesDoc(code);
    const [starting, privacy] = [sections[5]!, sections.at(-2)!].map(({ blocks }) => blocks.filter((block) => typeof block === "string"));
    // What a player gets as the game starts: their own hand, and no word more.
    expect(starting![0]!.split(/(?<=[.!?]) /u)).toHaveLength(2);
    expect(privacy!.filter((block) => block.includes("Lightning"))).toEqual([privacy![1]]);
    expect(privacy![1]).toContain("Crystal Eye");
  });

  it("the public words about gold coins say what the crystal of a team pays and gives back, by the shared amounts, and that what is invested stays in it", () => {
    const incomes = CRYSTAL_LEVELS.map(({ income }) => income);
    const most = Math.max(...incomes);
    const [last, from] = [incomes.length, incomes.indexOf(most) + 1];
    const says = {
      en: [`grows up to level ${last}.`, `at most ${formatNumber("en", incomes[0]!)} a day at level 1, and at most ${formatNumber("en", most)} from level ${from} on.`],
      lv: [`aug līdz ${last}. līmenim.`, `ne vairāk kā ${formatNumber("lv", incomes[0]!)} dienā 1. līmenī un ne vairāk kā ${formatNumber("lv", most)}, sākot no ${from}. līmeņa.`]
    };
    const stays = { en: "What is invested stays in the crystal", lv: "Ieguldītais paliek kristālā" };
    for (const locale of INDEXED_LOCALES) {
      const coinsNote = getAbout(locale).coinsNotes.join(" ");
      for (const words of says[locale]) expect(coinsNote, locale).toContain(words);
      expect(coinsNote, locale).toContain(`${CRYSTAL_BACK.percent}%`);
      expect(coinsNote, locale).toContain(formatList(locale, CRYSTAL_BACK.levels.map(String), "conjunction"));
      expect(coinsNote, locale).toContain(stays[locale]);
    }
  });

  it("the public words about gold coins say what the league pays on each of its levels, by the shared amounts, and what brings the whole prize", () => {
    const { prizeDays } = league.LEAGUE_CONFIG;
    const whole = { en: `Finished games on ${prizeDays} days bring the whole prize`, lv: `Visu balvu dod ${prizeDays} dienas ar pabeigtu spēli` };
    const pays = { en: "The Weekly League pays a prize", lv: "Nedēļas līga katras nedēļas beigās piešķir balvu" };
    const online = { en: "at least one of them online or in the Weekly League", lv: "vismaz viena ir tiešsaistē vai Nedēļas līgā" };
    for (const locale of INDEXED_LOCALES) {
      const coinsNote = getAbout(locale).coinsNotes.join(" ");
      const prizes = league.LEAGUE_LEVELS.map(({ tile }, nth) => `${formatNumber(locale, leagueReward(nth + 1))} (${tile})`);
      for (const words of [formatList(locale, prizes, "conjunction"), pays[locale], whole[locale], online[locale]]) expect(coinsNote, locale).toContain(words);
    }
    expect(getAbout("en").coinsNotes.join(" ")).toContain("5,000 (2-2), 10,000 (6-6)");
    expect(getAbout("lv").coinsNotes.join(" ")).toContain("un 50\u00a0000 (0-0)");
  });

  it("the public words about gold coins say what the puzzles of a day pay together, right or wrong, and that practice pays nothing", () => {
    const says = { en: ["three puzzles of a day", "right or wrong", "Practice pays nothing"], lv: ["Dienas trīs mīklas", "pareizas vai nepareizas", "Par treniņu"] };
    for (const locale of INDEXED_LOCALES) {
      const coinsNote = getAbout(locale).coinsNotes[0];
      for (const words of [...says[locale], formatNumber(locale, PUZZLE_COINS)]) expect(coinsNote, locale).toContain(words);
    }
  });

  it("the public words about gold coins say what creating a team costs, and that coins in its bank stay with the team", () => {
    const stays = { en: "stays with the team, even if you leave", lv: "paliek komandai, pat ja" };
    for (const locale of INDEXED_LOCALES) {
      const coinsNote = getAbout(locale).coinsNotes.join(" ");
      expect(coinsNote, locale).toContain(formatNumber(locale, TEAM_PRICE));
      expect(coinsNote, locale).toContain(stays[locale]);
    }
  });

  it("falls back to en for an unknown locale", () => {
    expect(getMpRulesDoc("xx")).toBe(getMpRulesDoc("en"));
  });
});
