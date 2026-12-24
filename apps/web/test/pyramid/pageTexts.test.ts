import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/pyramidPage/en";
import type { PyramidPageMessages } from "../../lib/locales/pyramidPage/types";
import { pyramidPageMessagesOf, pyramidPageTexts } from "../../lib/pyramid/pageTexts";

/**
 * The texts only the public Daily Pyramid page has (its title, its description,
 * its few labels), in every language of the game. The rules themselves are not
 * here: they are the game's own texts.
 */

const KEYS = Object.keys(en) as (keyof PyramidPageMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();
const numbers = (text: string): string[] => [...new Set(text.match(/\d+/gu) ?? [])].sort();

describe.each(CODES)("the public Daily Pyramid page's texts: %s", (code) => {
  const messages = pyramidPageMessagesOf(code);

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
    const t = pyramidPageTexts(code);
    const values: Record<string, string | number> = { game: "Daily Pyramid", site: "Domino Poker", tiles: 41, rows: 83, pockets: 97 };
    for (const key of KEYS) {
      const text = t(key, values);
      expect(text, key).not.toMatch(/[{}]/u);
      for (const name of placeholders(en[key])) {
        expect(text, key).toContain(String(values[name.slice(1, -1)]));
      }
    }
  });

  it("never translates the game's name: where English names it, the text names it the same", () => {
    const naming = KEYS.filter((key) => en[key].includes("Daily Pyramid"));
    expect(naming).toEqual(expect.arrayContaining(["title", "lead"]));
    for (const key of naming) expect(messages[key], key).toContain("Daily Pyramid");
  });

  it("types only the numbers English types", () => {
    for (const key of KEYS) expect(numbers(messages[key]), key).toEqual(numbers(en[key]));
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

describe("the public Daily Pyramid page's texts across the languages", () => {
  it("give every language its own title and its own description", () => {
    for (const key of ["title", "description"] as const) {
      const texts = CODES.map((code) => pyramidPageMessagesOf(code)[key]);
      expect(new Set(texts).size, key).toBe(CODES.length);
    }
  });
});
