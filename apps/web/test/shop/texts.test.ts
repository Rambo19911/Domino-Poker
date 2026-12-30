import type { SeasonId } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/shop/en";
import type { ShopMessages } from "../../lib/locales/shop/types";
import { seasonTexts, shopMessagesOf, shopTexts } from "../../lib/store/texts";

const KEYS = Object.keys(en) as (keyof ShopMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

/** A name that stays as it is in every language, and a number that many write alike. */
const SAME_EVERYWHERE: ReadonlySet<string> = new Set(["Club", "−{percent}%", "Crystal Eye"]);
/** Words a language writes as English does. */
const SAME_WORD: Partial<Record<Locale, readonly string[]>> = {
  de: ["Standard", "Gold", "Finalist", "Tickets", "Winter"],
  fr: ["Table", "Points", "Stickers", "Standard", "Pause", "Tickets", "{count} point", "{count} points"],
  sv: ["Standard", "Silver", "Finalist"],
  no: ["Standard", "Finalist", "Pause", "Start", "Send {gift} · {price}"],
  da: ["Standard", "Finalist", "Pause", "Start", "Send {gift} · {price}", "{count} point"],
  it: ["Standard"],
  nl: ["Banners", "Stickers", "Week", "Finalist", "Tickets", "Winter", "Level {level}"],
  pl: ["Standard", "Patron"],
  ro: ["Standard", "Finalist"],
  pt: ["Banners"],
  et: ["Finalist"],
  cs: ["Patron"]
};

const SEASONS: readonly SeasonId[] = ["winter", "spring", "summer", "autumn"];

const LONGEST_BUTTON = Math.max(...CODES.map((code) => shopMessagesOf(code).guestBuy.length));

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

  it("says every sentence of a season for that season alone, with its numbers", () => {
    const said = SEASONS.map((season) => {
      const { toLook, ...sentences } = seasonTexts(code, season);
      expect(toLook(1, 4)).toMatch(/1.*4|4.*1/u);
      return { ...sentences, toLook: toLook(1, 4) };
    });
    for (const part of Object.keys(said[0]!) as (keyof (typeof said)[number])[]) {
      const four = said.map((sentences) => sentences[part]);
      expect(new Set(four).size, four.join(" | ")).toBe(SEASONS.length);
      expect(placeholders(four.join()), part).toEqual([]);
    }
  });

  it("keeps the buttons of a whole collection within the longest text the same button has in any language", () => {
    const text = shopTexts(code);
    // The picture of a coin after the price is as wide as three letters; the old price, crossed out, stands before the new one.
    const priced = [
      text("setBuyAll", { price: "950 000 855 000" }), text("setBuyOthers", { missing: 3, price: 800_000 }), text("setBuyLast", { price: 300_000 })
    ].map((label) => `${label}   `);
    const labels = [...priced, text("setTryOn"), text("setTakeOff"), text("setWearAll")];
    expect(labels.filter((label) => label.length > LONGEST_BUTTON)).toEqual([]);
  });

  if (code !== "en") it("is translated: only the listed words are the English ones", () => {
    const same = KEYS.filter((key) => messages[key] === en[key]).map((key) => en[key]);
    expect(same.filter((text) => !SAME_EVERYWHERE.has(text) && SAME_WORD[code]?.includes(text) !== true)).toEqual([]);
  });
});

describe("the look of a season", () => {
  it("is offered, counted and given in the words of its place", () => {
    const { toLook, whole, partOf, yours, gives, allYear } = seasonTexts("en", "winter");
    expect({ whole, partOf, toLook: toLook(1, 4), yours, gives, allYear }).toEqual({
      whole: "The whole collection = the Winter look",
      partOf: "The whole collection: the Winter look",
      toLook: "1 of 4 to the Winter look",
      yours: "Winter is yours",
      gives: "Own the whole collection and Winter is yours: snow, colors and ice on every screen, window and table. All year.",
      allYear: "Winter is yours all year: snow, colors and ice on every screen, window and table."
    });
  });

  it.each(SEASONS)("names %s and no other season", (season) => {
    const { name, toLook, whole, partOf, yours, gives, allYear } = seasonTexts("en", season);
    const others = SEASONS.filter((other) => other !== season).map((other) => seasonTexts("en", other).name);
    for (const sentence of [toLook(1, 4), whole, partOf, yours, gives, allYear]) {
      expect(sentence).toContain(name);
      expect(others.filter((other) => sentence.includes(other)), sentence).toEqual([]);
    }
  });
});
