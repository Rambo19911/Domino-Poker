import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { classicRules, type ClassicRuleBlock, type ClassicRuleNumbers } from "../../lib/classic/rulesDoc";
import { classicTexts } from "../../lib/classic/texts";
import { locales } from "../../lib/i18n";

/**
 * Classic Domino's rules as a player reads them. Every number in them is the
 * configuration's: a rule changed there changes here, in every language.
 */

const words = (block: ClassicRuleBlock): readonly string[] => (block.kind === "text" ? [block.text] : block.items);
const read = (locale: Parameters<typeof classicTexts>[0], numbers?: ClassicRuleNumbers): string =>
  classicRules(classicTexts(locale), locale, numbers)
    .flatMap((section) => [section.title, ...section.blocks.flatMap(words)])
    .join("\n");
const numbersIn = (text: string): number[] => [...new Set((text.match(/\d+/gu) ?? []).map(Number))].sort((a, b) => a - b);

describe("Classic Domino's rules", () => {
  it("go from the game to the coins, section by section", () => {
    const rules = classicRules(classicTexts("en"), "en");
    expect(rules.map((section) => section.id)).toEqual(["game", "deal", "start", "turn", "end", "score", "rooms", "coins"]);
    expect(rules.map((section) => section.title)).toEqual([
      "The game",
      "The deal",
      "Who starts",
      "A turn",
      "How a round ends",
      "Points and places",
      "Open rooms",
      "Entry fee and pot"
    ]);
    for (const section of rules) expect(section.blocks.length).toBeGreaterThan(0);
  });

  it("say the numbers the game is played by", () => {
    const text = read("en");
    expect(text).toContain("Tiles in the set: 28. Each of the four players is dealt 7.");
    expect(text).toContain("the player holding 6-6 starts");
    expect(text).toContain("from 50 to 300, in steps of 50");
    expect(text).toContain("after a countdown: 10 seconds.");
    expect(text).toContain("Time for a turn: 20 seconds. If it runs out");
    expect(text).toContain("After 3 missed turns in a row you are marked (A)");
    expect(text).toContain("share the pot: 70% and 30%.");
    expect(text).toContain("the whole pot for first place and 30% for second place");
  });

  it("take every number from the configuration: other rules, other words, and no number of their own", () => {
    const other: ClassicRuleNumbers = {
      handSize: 9,
      openingTile: { side1: 5, side2: 4 },
      target: { min: 110, max: 330, step: 55 },
      turnMs: 47_000,
      countdownMs: 13_000,
      idleMarkAfterTimeouts: 2,
      potSharePercent: { first: 61, second: 39 }
    };
    expect(numbersIn(read("en", other))).toEqual([2, 4, 5, 9, 13, 36, 39, 47, 55, 61, 110, 330]);
    expect(numbersIn(read("en"))).toEqual([3, 6, 7, 10, 20, 28, 30, 50, 70, 300]);
  });

  it("mark a player after one missed turn in the singular", () => {
    expect(read("en", { ...CLASSIC_CONFIG, idleMarkAfterTimeouts: 1 })).toContain("After a missed turn you are marked (A)");
  });

  it("are whole in every language: no blank left unfilled, and the same numbers as in English", () => {
    const english = numbersIn(read("en"));
    for (const { code: locale } of locales) {
      const text = read(locale);
      expect(text, locale).not.toMatch(/[{}]/u);
      expect(numbersIn(text), locale).toEqual(english);
      expect(text, locale).toContain("(A)");
      // A length of time is written out, so a sentence never ends in an abbreviation's own full stop.
      expect(text, locale).not.toMatch(/\.\./u);
    }
  });
});
