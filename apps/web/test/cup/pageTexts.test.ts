import { describe, expect, it } from "vitest";

import { cupPageMessagesOf, cupPageTexts } from "../../lib/cup/pageTexts";
import { cupTexts } from "../../lib/cup/texts";
import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/cupPage/en";
import type { CupPageMessages } from "../../lib/locales/cupPage/types";

/**
 * The texts only the public page about the cup has (its title, its description,
 * its lead and a few labels), in every language of the game. The rules are not
 * here: the page reads them where the arena's Rules tab does.
 */

const KEYS = Object.keys(en) as (keyof CupPageMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();

describe.each(CODES)("the public cup page's texts: %s", (code) => {
  const messages = cupPageMessagesOf(code);
  const names = { cup: cupTexts(code)("title"), site: "Domino Poker" };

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
    const t = cupPageTexts(code);
    for (const key of KEYS) {
      const text = t(key, names);
      expect(text, key).not.toMatch(/[{}]/u);
      for (const name of placeholders(en[key])) expect(text, key).toContain(names[name.slice(1, -1) as keyof typeof names]);
    }
  });

  it("names the tournament and the site only through their blanks: the name is the game's own text", () => {
    for (const key of KEYS) {
      expect(messages[key], key).not.toContain(names.cup);
      expect(messages[key], key).not.toContain(names.site);
    }
  });

  it("types no number: the page's numbers come from the configuration", () => {
    for (const key of KEYS) expect(messages[key], key).not.toMatch(/\d/u);
  });

  it("has a description a search engine shows whole: 50 to 160 characters with the names in", () => {
    const length = cupPageTexts(code)("description", names).length;
    expect(length).toBeGreaterThanOrEqual(50);
    expect(length).toBeLessThanOrEqual(160);
  });

  it.skipIf(code === "en")("is translated: none of its texts is the English one", () => {
    for (const key of KEYS) expect(messages[key], key).not.toBe(en[key]);
  });
});

describe("the public cup page's texts across the languages", () => {
  it("name the tournament in the title and the lead, and the site in the title, the description, the lead and the footer", () => {
    expect(KEYS.filter((key) => en[key].includes("{cup}"))).toEqual(["title", "lead", "footer", "shareImageAlt"]);
    expect(KEYS.filter((key) => en[key].includes("{site}"))).toEqual(["title", "description", "lead", "footer"]);
  });

  it("give every language its own title and its own description", () => {
    for (const key of ["title", "description"] as const) {
      const texts = CODES.map((code) => cupPageMessagesOf(code)[key]);
      expect(new Set(texts).size, key).toBe(CODES.length);
    }
  });
});
