// @vitest-environment happy-dom
import { league } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { getAppStrings, locales, type Locale } from "../../lib/i18n";
import { leagueRules, type LeagueRuleNumbers } from "../../lib/league/rulesDoc";
import { leagueMessagesOf, leagueTexts } from "../../lib/league/texts";

/** The rules of the league as a player reads them. */

const { LEAGUE_CONFIG, LEAGUE_LEVELS, RATING_CONFIG } = league;
type Section = ReturnType<typeof leagueRules>[number];

const rulesOf = (locale: Locale, numbers?: LeagueRuleNumbers): readonly Section[] => leagueRules(leagueTexts(locale), locale, numbers);
const textsOf = ({ blocks }: Section): readonly string[] => blocks.flatMap((block) => (block.kind === "text" ? [block.text] : block.items));
const linesOf = (section: Section): readonly string[] => [section.title, ...textsOf(section)];
const read = (locale: Locale, numbers?: LeagueRuleNumbers): string => rulesOf(locale, numbers).flatMap(linesOf).join("\n");
const sayOf = (id: string, locale: Locale): string => textsOf(rulesOf(locale).find((section) => section.id === id)!).join("\n");
/** Every number in the order it is read, however the language parts its thousands. */
const numbersIn = (text: string): number[] => (text.replace(/(\d)[.,\s](?=\d{3}(?!\d))/gu, "$1").match(/\d+/gu) ?? []).map(Number);
const sorted = (numbers: readonly number[]): number[] => [...numbers].sort((a, b) => a - b);

describe("the rules of the league", () => {
  it("go from the week to the rating, a lone text as a paragraph and several as a list", () => {
    expect(rulesOf("en").map(({ id, title, blocks }) => [id, title, ...blocks.map((block) => (block.kind === "text" ? "text" : block.items.length))])).toEqual([
      ["week", "The week", "text"],
      ["game", "The day's game", 2],
      ["points", "Points", "text"],
      ["levels", "Up and down", "text"],
      ["group", "The group", "text"],
      ["prize", "The prize", "text"],
      ["help", "Help", "text"],
      ["rating", "Rating", "text"]
    ]);
  });

  it("have each text there is about them, once", () => {
    const messages = leagueMessagesOf("en");
    const keys = Object.keys(messages).filter((key) => /^rules[A-Z]/u.test(key));
    const template = leagueRules(((key: keyof typeof messages) => String(messages[key])) as unknown as ReturnType<typeof leagueTexts>, "en");
    // The rating is called as everywhere in the league.
    expect(template.flatMap(linesOf).sort()).toEqual([...keys, "rating"].map((key) => messages[key as keyof typeof messages]).sort());
  });

  it("say the numbers the league is played by", () => {
    const { rounds, bots, base, groupSize, limitedFrom, bestUp, absenceFalls, prizeDays } = LEAGUE_CONFIG;
    const levels = [LEAGUE_LEVELS.length, 2, 2, 0, 0, 2, absenceFalls];
    expect(numbersIn(read("en"))).toEqual([0, 0, 7, rounds, bots, 0, 0, base, 1, 4, ...levels, groupSize, limitedFrom, bestUp, prizeDays, RATING_CONFIG.start, RATING_CONFIG.weekLimit]);
  });

  it("tell the hour at which a week and a day end by the clock of 24 hours", () => {
    expect(sayOf("week", "en")).toBe("A week runs from Monday 00:00 UTC to the next Monday. All 7 days count.");
    expect(sayOf("game", "en")).toContain("until the day ends at 00:00 UTC.");
  });

  it("take them from the configuration: another number is another word, in every language", () => {
    const { rounds, bots, base, groupSize, limitedFrom, bestUp, absenceFalls, prizeDays } = { rounds: 11, bots: 12, base: 1_300, groupSize: 14, limitedFrom: 15, bestUp: 16, absenceFalls: 17, prizeDays: 18 };
    const numbers: LeagueRuleNumbers = {
      ...{ rounds, bots, base, groupSize, limitedFrom, bestUp, absenceFalls, prizeDays },
      epicFrom: 3,
      levels: [{ tile: "3-3", up: 1, down: null }, { tile: "4-4", up: 1, down: 1 }, { tile: "5-5", up: 1, down: 1 }, { tile: "6-6", up: null, down: 1 }],
      rating: { start: 2_100, weekLimit: 22 }
    };
    const said = [0, 0, 7, rounds, bots, 0, 0, base, 5, 5, 4, 3, 3, 6, 6, 1, absenceFalls, groupSize, limitedFrom, bestUp, prizeDays, 2_100, 22];
    expect(read("en", numbers)).toContain("You start the day with 1,300 points.");
    for (const { code } of locales) {
      expect(read(code, numbers), code).not.toMatch(/[{}]/u);
      expect(sorted(numbersIn(read(code, numbers))), code).toEqual(sorted(said));
    }
  });

  it("name the club bot of each level as the settings of a game do, and the tile from which it is the stronger one", () => {
    expect(sayOf("points", "en")).toContain("In the lower levels the club bot is Medium, from the tile 1-4 on it is Epic.");
    expect(LEAGUE_LEVELS.map(({ tile }, nth) => [tile, league.clubBotOf(nth + 1)]).find(([, bot]) => bot === "epic")).toEqual(["1-4", "epic"]);
    for (const { code } of locales) {
      const { difficultyMedium, difficultyEpic } = getAppStrings(code);
      const said = sayOf("points", code);
      expect(said.indexOf(difficultyMedium), code).toBeGreaterThan(0);
      expect(said.lastIndexOf(difficultyEpic), code).toBeGreaterThan(said.indexOf(difficultyMedium));
    }
  });

  it("name the helpers and the game as they are called in every language", () => {
    expect(sayOf("help", "en")).toBe("The Sage, Lightning and Crystal Eye work as in other games.");
    for (const { code } of locales) {
      for (const helper of ["The Sage", "Lightning", "Crystal Eye"]) expect(sayOf("help", code), code).toContain(helper);
      for (const id of ["game", "rating"]) expect(sayOf(id, code), code).toContain("Domino Poker");
    }
  });
});
