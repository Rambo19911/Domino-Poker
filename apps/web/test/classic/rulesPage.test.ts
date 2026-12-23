import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { classicRulesPage, type ClassicPageNumbers } from "../../lib/classic/rulesPage";
import { classicRules, type ClassicRuleBlock } from "../../lib/classic/rulesDoc";
import { classicTexts } from "../../lib/classic/texts";
import { locales, type Locale } from "../../lib/i18n";

/**
 * Classic Domino's rules as the public page says them: the rules dialog's own
 * sections, a lead before them and the leaderboard's rule after them. Every
 * number is the configuration's, so the page can not say what the game does not do.
 */

const words = (block: ClassicRuleBlock): readonly string[] => (block.kind === "text" ? [block.text] : block.items);
const read = (locale: Locale, numbers?: ClassicPageNumbers): string => {
  const page = classicRulesPage(locale, numbers);
  return [page.lead, ...page.sections.flatMap((section) => [section.title, ...section.blocks.flatMap(words)])].join("\n");
};
const numbersIn = (text: string): number[] => [...new Set((text.match(/\d+/gu) ?? []).map(Number))].sort((a, b) => a - b);

describe("Classic Domino's public rules page", () => {
  it("says the rules dialog's sections, word for word, in every language", () => {
    for (const { code } of locales) {
      const dialog = classicRules(classicTexts(code), code);
      expect(classicRulesPage(code).sections.slice(0, dialog.length), code).toEqual(dialog);
    }
  });

  it("ends with the leaderboard's rule, and opens with what the game is", () => {
    const page = classicRulesPage("en");
    expect(page.sections.map((section) => section.id)).toEqual([
      "game",
      "deal",
      "start",
      "turn",
      "end",
      "score",
      "rooms",
      "coins",
      "lightning",
      "leaderboard"
    ]);
    expect(page.sections.at(-1)).toEqual({
      id: "leaderboard",
      title: "Classic Domino leaderboard",
      blocks: [
        {
          kind: "text",
          text: "The rating is the share of rated games won. A game is rated when all four players were registered people. Rated games needed to appear here: 10."
        }
      ]
    });
  });

  it("names in its lead the points a game is played to as what they are: chosen, from the least to the most", () => {
    const { min, max } = CLASSIC_CONFIG.target;
    expect(classicRulesPage("en").lead).toBe(
      `Classic Domino: match the open ends of the line, be the first to play your last tile, and play to the points you choose, from ${min} to ${max}, against bots or real players.`
    );
    expect(classicRulesPage("lv").lead).toBe(
      `Classic Domino: pieliec kauliņu pie virknes vaļējā gala, pirmais noliec visus savus kauliņus un spēlē līdz paša izvēlētam punktu skaitam, no ${min} līdz ${max}, pret botiem vai īstiem spēlētājiem.`
    );
    // The lobby's sentence names the one target a game has before another is chosen: not the page's to say.
    for (const { code } of locales) {
      const { lead } = classicRulesPage(code);
      expect(numbersIn(lead), code).toEqual([min, max]);
      expect(lead, code).not.toBe(classicTexts(code)("aboutClassic", { target: CLASSIC_CONFIG.target.default }));
      expect(lead.startsWith("Classic Domino"), code).toBe(true);
    }
  });

  it("gives every section an id of its own, to link to", () => {
    const ids = classicRulesPage("en").sections.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+$/u);
  });

  it("says the numbers the game is played by", () => {
    expect(numbersIn(read("en"))).toEqual(
      [
        CLASSIC_CONFIG.idleMarkAfterTimeouts,
        CLASSIC_CONFIG.openingTile.side1,
        CLASSIC_CONFIG.handSize,
        CLASSIC_CONFIG.countdownMs / 1000,
        CLASSIC_CONFIG.turnMs / 1000,
        CLASSIC_CONFIG.handSize * 4,
        CLASSIC_CONFIG.potSharePercent.second,
        CLASSIC_CONFIG.target.min,
        CLASSIC_CONFIG.potSharePercent.first,
        CLASSIC_CONFIG.target.max
      ].sort((a, b) => a - b)
    );
    // The countdown's seconds and the leaderboard's games are the same number today.
    expect(classic.CLASSIC_LEADERBOARD_MIN_GAMES).toBe(CLASSIC_CONFIG.countdownMs / 1000);
    // The target a game has unless another is chosen is the lobby's to name, not a rule: the page does not say it.
    expect(numbersIn(read("en"))).not.toContain(CLASSIC_CONFIG.target.default);
  });

  it("takes every number from the configuration: other rules, other words, and no number of its own", () => {
    const other: ClassicPageNumbers = {
      handSize: 9,
      openingTile: { side1: 5, side2: 4 },
      target: { min: 110, max: 330, step: 55 },
      turnMs: 47_000,
      countdownMs: 13_000,
      idleMarkAfterTimeouts: 2,
      potSharePercent: { first: 61, second: 39 },
      leaderboardMinGames: 17
    };
    expect(numbersIn(read("en", other))).toEqual([2, 4, 5, 9, 13, 17, 36, 39, 47, 55, 61, 110, 330]);
    expect(classicRulesPage("en", other).lead).toContain("play to the points you choose, from 110 to 330,");
    expect(read("en", other)).toContain("Rated games needed to appear here: 17.");
  });

  it("is whole in every language: no blank left unfilled, and the same numbers as in English", () => {
    const english = numbersIn(read("en"));
    for (const { code } of locales) {
      const text = read(code);
      expect(text, code).not.toMatch(/[{}]/u);
      expect(numbersIn(text), code).toEqual(english);
      expect(text, code).toContain("Classic Domino");
    }
  });
});
