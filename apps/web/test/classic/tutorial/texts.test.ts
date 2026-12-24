import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { FIVES_HINTS, HINTS } from "../../../lib/classic/tutorial/hints";
import { hintWords, tutorialMessagesOf, tutorialTexts } from "../../../lib/classic/tutorial/texts";
import { locales, type Locale } from "../../../lib/i18n";
import { en } from "../../../lib/locales/classicTutorial/en";
import { en as fivesEn } from "../../../lib/locales/fives/en";
import type { TutorialMessages } from "../../../lib/locales/classicTutorial/types";

const KEYS = Object.keys(en) as (keyof TutorialMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);
const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();

/** The most a hint may be long: what fits its place beside the seat of the smallest phone (measured in a browser, 320×568). */
const LONGEST = 96;

describe("the first game's hints, English", () => {
  it("has a text for every hint and for the way out, and nothing else", () => {
    expect([...KEYS].sort()).toEqual([...HINTS, "skip"].sort());
  });

  it("names the turn's time and the match's points from the configuration and the table, never typed", () => {
    const t = tutorialTexts("en");
    expect(hintWords("clock", t, { target: 150 })).toBe(`A turn lasts ${CLASSIC_CONFIG.turnMs / 1000} seconds. After that, the game plays a tile for you.`);
    expect(hintWords("target", t, { target: 150 })).toBe("Points add up from round to round. The first to reach 150 wins the game.");
    expect(hintWords("target", t, { target: 50 })).toContain("reach 50 ");
  });

  it("does not say \"your turn\", the words the table's own pill is found by", () => {
    for (const key of KEYS) expect(en[key].toLowerCase(), key).not.toContain("your turn");
  });
});

describe("the first game's hints of All Fives, English", () => {
  const words = (hint: (typeof FIVES_HINTS)[number]) => hintWords(hint, tutorialTexts("en", "fives"), { target: 150, points: 15 });

  it("has words of its own where the game differs, with the points the table has", () => {
    expect(words("chooseEnd")).toBe(fivesEn.hintChooseEnd);
    expect(words("points")).toBe("+15 at a tile is what it scores if you play it now.");
    expect(words("ends")).toBe(fivesEn.hintEnds);
    expect(words("spinner")).toBe(fivesEn.hintSpinner);
    expect(words("roundWon")).toBe(fivesEn.hintRoundWon);
  });

  it("has Classic's for the rest", () => {
    const classic = tutorialTexts("en");
    for (const hint of ["clock", "pass", "blocked", "target"] as const) expect(words(hint), hint).toBe(hintWords(hint, classic, { target: 150 }));
    expect(tutorialTexts("en", "fives")("skip")).toBe(en.skip);
  });
});

describe.each(CODES)("the first game's hints: %s", (code) => {
  const messages = tutorialMessagesOf(code);

  it("has exactly the English keys, each a text that is not empty and has no stray brace", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(messages[key].trim(), key).not.toBe("");
      expect(messages[key].replace(/\{\w+\}/gu, ""), key).not.toMatch(/[{}]/u);
    }
  });

  it("uses the placeholders English uses, and no others", () => {
    for (const key of KEYS) expect(placeholders(messages[key]), key).toEqual(placeholders(en[key]));
  });

  it("types no number: every number comes from the configuration or the table", () => {
    for (const key of KEYS) expect(messages[key].replace(/\{\w+\}/gu, ""), key).not.toMatch(/\d/u);
  });

  it("fills every placeholder of every hint", () => {
    const t = tutorialTexts(code);
    for (const hint of HINTS) expect(hintWords(hint, t, { target: 100 }), hint).not.toMatch(/[{}]/u);
  });

  it("fills every placeholder of every hint of All Fives", () => {
    const t = tutorialTexts(code, "fives");
    for (const hint of FIVES_HINTS) expect(hintWords(hint, t, { target: 100, points: 15 }), hint).not.toMatch(/[{}]/u);
  });

  it("keeps every hint short: one or two sentences that fit the smallest phone's place", () => {
    const t = tutorialTexts(code);
    for (const hint of HINTS) {
      const words = hintWords(hint, t, { target: CLASSIC_CONFIG.target.max });
      expect(words.length, `${hint}: ${words}`).toBeLessThanOrEqual(LONGEST);
      expect(words.split(/[.!?](?:\s|$)/u).filter((part) => part.trim() !== "").length, hint).toBeLessThanOrEqual(2);
    }
  });

  if (code !== "en") it("is translated: no text is the English one", () => {
    for (const key of KEYS) expect(messages[key], key).not.toBe(en[key]);
  });
});
