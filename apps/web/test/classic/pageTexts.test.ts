import { describe, expect, it } from "vitest";

import { classicPageMessagesOf, classicPageTexts } from "../../lib/classic/pageTexts";
import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/classicPage/en";
import type { ClassicPageMessages } from "../../lib/locales/classicPage/types";

/**
 * The texts only the public rules page has (its title, its description, its
 * few labels), in every language of the game. The rules themselves are not
 * here: the page reads them where the rules dialog does.
 */

const KEYS = Object.keys(en) as (keyof ClassicPageMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();

describe.each(CODES)("the public rules page's texts: %s", (code) => {
  const messages = classicPageMessagesOf(code);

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
    const t = classicPageTexts(code);
    const values: Record<string, string | number> = { game: "Classic Domino", site: "Domino Poker", min: 41, max: 83 };
    for (const key of KEYS) {
      const text = t(key, values);
      expect(text, key).not.toMatch(/[{}]/u);
      for (const name of placeholders(en[key])) {
        expect(text, key).toContain(String(values[name.slice(1, -1)]));
      }
    }
  });

  it("never translates a game's name: where English names it, the text names it the same", () => {
    // "Domino Poker" is written in no text today: the footer names the site through `{site}`.
    for (const name of ["Classic Domino", "Domino Poker"]) {
      const naming = KEYS.filter((key) => en[key].includes(name));
      if (name === "Classic Domino") expect(naming.length, name).toBeGreaterThan(0);
      for (const key of naming) expect(messages[key], key).toContain(name);
    }
  });

  it("types no number: the page's numbers come from the configuration", () => {
    for (const key of KEYS) expect(messages[key], key).not.toMatch(/\d/u);
  });

  it.skipIf(code === "en")("is translated: none of its texts is the English one", () => {
    for (const key of KEYS) expect(messages[key], key).not.toBe(en[key]);
  });
});

describe("the public rules page's texts across the languages", () => {
  it("leave the points a game is played to to the configuration: the lead has a blank for the least and the most", () => {
    for (const code of CODES) expect(placeholders(classicPageMessagesOf(code).lead), code).toEqual(["{max}", "{min}"]);
  });


  it("give every language its own title and its own description", () => {
    for (const key of ["title", "description"] as const) {
      const texts = CODES.map((code) => classicPageMessagesOf(code)[key]);
      expect(new Set(texts).size, key).toBe(CODES.length);
    }
  });
});
