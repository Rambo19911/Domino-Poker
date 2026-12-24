import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/shop/en";
import type { ShopMessages } from "../../lib/locales/shop/types";
import { shopMessagesOf } from "../../lib/store/texts";

const KEYS = Object.keys(en) as (keyof ShopMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

/** Names that stay as they are in every language. */
const SAME_EVERYWHERE: ReadonlySet<string> = new Set(["Club"]);
/** Words a language writes as English does. */
const SAME_WORD: Partial<Record<Locale, readonly string[]>> = {
  de: ["Standard", "Gold", "Finalist", "Tickets", "Winter"],
  fr: ["Table", "Points", "Stickers", "Standard", "Pause", "Tickets", "{count} point", "{count} points"],
  sv: ["Standard", "Silver", "Finalist"],
  no: ["Standard", "Finalist", "Pause", "Start", "Send {gift} · {price}"],
  da: ["Standard", "Finalist", "Pause", "Start", "Send {gift} · {price}", "{count} point"],
  it: ["Standard"],
  nl: ["Banners", "Stickers", "Week", "Finalist", "Tickets", "Winter"],
  pl: ["Standard", "Patron"],
  ro: ["Standard", "Finalist"],
  pt: ["Banners"],
  et: ["Finalist"],
  cs: ["Patron"]
};

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();

describe.each(CODES)("store texts: %s", (code) => {
  const messages = shopMessagesOf(code);

  it("has exactly the English keys, each with a text and the English placeholders", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(messages[key].trim(), key).not.toBe("");
      expect(placeholders(messages[key]), key).toEqual(placeholders(en[key]));
    }
  });

  it("names no two tabs, and no two sections, alike", () => {
    for (const group of ["tab", "section"]) {
      const names = KEYS.filter((key) => key.startsWith(group)).map((key) => messages[key]);
      expect(new Set(names).size, names.join(", ")).toBe(names.length);
    }
  });

  if (code !== "en") it("is translated: only the listed words are the English ones", () => {
    const same = KEYS.filter((key) => messages[key] === en[key]).map((key) => en[key]);
    expect(same.filter((text) => !SAME_EVERYWHERE.has(text) && SAME_WORD[code]?.includes(text) !== true)).toEqual([]);
  });
});
