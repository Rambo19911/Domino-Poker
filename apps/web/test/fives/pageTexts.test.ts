import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/fivesPage/en";
import type { FivesPageMessages } from "../../lib/locales/fivesPage/types";
import { fivesPageMessagesOf, fivesPageTexts } from "../../lib/fives/pageTexts";

/**
 * The texts only the public All Fives page has (its title, its description,
 * its few labels), in every language of the game. The rules themselves are not
 * here: they are the game's own texts.
 */

const KEYS = Object.keys(en) as (keyof FivesPageMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();
const numbers = (text: string): string[] => [...new Set(text.match(/\d+/gu) ?? [])].sort();

describe.each(CODES)("the public All Fives page's texts: %s", (code) => {
  const messages = fivesPageMessagesOf(code);

  it("has exactly the English keys, each a text", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) expect(typeof messages[key], key).toBe("string");
  });

  it("has no empty text and no stray brace", () => {
    for (const key of KEYS) {
      expect(messages[key].trim(), key).not.toBe("");
      expect(messages[key].replace(/\{\w+\}/gu, ""), key).not.toMatch(/[{}]/u);
    }
  });

  it("uses the placeholders English uses, and no others", () => {
    for (const key of KEYS) expect(placeholders(messages[key]), key).toEqual(placeholders(en[key]));
  });

  it("fills every placeholder of every text", () => {
    const t = fivesPageTexts(code);
    const values: Record<string, string | number> = { game: "All Fives", site: "Domino Poker", min: 41, max: 83 };
    for (const key of KEYS) {
      const text = t(key, values);
      expect(text, key).not.toMatch(/[{}]/u);
      for (const name of placeholders(en[key])) {
        expect(text, key).toContain(String(values[name.slice(1, -1)]));
      }
    }
  });

  it("never translates the game's name: where English names it, the text names it the same", () => {
    const naming = KEYS.filter((key) => en[key].includes("All Fives"));
    expect(naming).toEqual(expect.arrayContaining(["title", "lead"]));
    // German joins it to its noun with hyphens: "All-Fives-Tisch".
    for (const key of naming) expect(messages[key], key).toMatch(/All[ -]Fives/u);
  });

  it("types no number but the five the game is about: the rest comes from the configuration", () => {
    for (const key of KEYS) expect(numbers(messages[key]).filter((number) => number !== "5"), key).toEqual([]);
  });

  it("has a title and a description a search engine shows whole", () => {
    expect(messages.title.length).toBeLessThanOrEqual(65);
    expect(messages.description.length).toBeGreaterThanOrEqual(50);
    expect(messages.description.length).toBeLessThanOrEqual(160);
  });

  if (code !== "en") it("is translated: none of its texts is the English one", () => {
    for (const key of KEYS) expect(messages[key], key).not.toBe(en[key]);
  });
});

describe("the public All Fives page's texts across the languages", () => {
  it("give every language its own title and its own description", () => {
    for (const key of ["title", "description"] as const) {
      const texts = CODES.map((code) => fivesPageMessagesOf(code)[key]);
      expect(new Set(texts).size, key).toBe(CODES.length);
    }
  });
});
