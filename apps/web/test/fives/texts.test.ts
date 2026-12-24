import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/fives/en";
import type { FivesMessages } from "../../lib/locales/fives/types";
import { fivesMessagesOf, fivesTexts } from "../../lib/fives/texts";
import { intlLocale, type Message, type PluralCategory } from "../../lib/text/translate";

const KEYS = Object.keys(en) as (keyof FivesMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);
const FORMS: readonly PluralCategory[] = ["zero", "one", "two", "few", "many", "other"];

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();
const numbers = (text: string): string[] => [...new Set(text.match(/\d+/gu) ?? [])].sort();
const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const namesIn = (message: Message): string[] => [...new Set(formsOf(message).flatMap(placeholders))].sort();

describe.each(CODES)("All Fives texts: %s", (code) => {
  const messages = fivesMessagesOf(code);

  it("has exactly the English keys, a text where English has one and plural forms where English has those", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(typeof messages[key], key).toBe(typeof en[key]);
    }
  });

  it("has no empty text and no stray brace", () => {
    for (const key of KEYS) {
      for (const text of formsOf(messages[key])) {
        expect(text.trim(), key).not.toBe("");
        expect(text.replace(/\{\w+\}/gu, ""), key).not.toMatch(/[{}]/u);
      }
    }
  });

  it("uses the placeholders English uses, and no others", () => {
    for (const key of KEYS) {
      for (const text of formsOf(messages[key])) {
        expect(placeholders(text), key).toEqual(namesIn(en[key]));
      }
    }
  });

  it("writes every plural form its language needs for a whole number, and only forms that exist", () => {
    const rules = new Intl.PluralRules(intlLocale(code));
    const needed = new Set<string>();
    for (let count = 0; count <= 1_000; count += 1) needed.add(rules.select(count));
    for (const key of KEYS) {
      const message = messages[key];
      if (typeof message === "string") continue;
      for (const category of needed) expect(Object.keys(message), `${key} needs "${category}"`).toContain(category);
      for (const form of Object.keys(message)) expect(FORMS, `${key}.${form}`).toContain(form);
    }
  });

  it("never translates the game's name: where English names it, the text names it the same", () => {
    const naming = KEYS.filter((key) => formsOf(en[key]).some((text) => text.includes("All Fives")));
    expect(naming).toEqual(expect.arrayContaining(["about", "lbTitle", "tableLabel", "guideTitle"]));
    for (const key of naming) {
      // German joins it to its noun with hyphens: "All-Fives-Tisch".
      for (const text of formsOf(messages[key])) expect(text, key).toMatch(/All[ -]Fives/u);
    }
  });

  it("types only the numbers English types, those of the examples: the rest comes from the configuration", () => {
    const typing = KEYS.filter((key) => formsOf(en[key]).some((text) => numbers(text).length > 0));
    expect(typing).toEqual(["hintEnds", "hintRoundWon", "guideEnds", "guideEndsExample", "guideRoundOut"]);
    // The game is about fives: a language may write that one number as a word or as a digit.
    const typed = (text: string) => numbers(text).filter((number) => number !== "5");
    for (const key of KEYS) {
      for (const text of formsOf(messages[key])) expect(typed(text), key).toEqual(typed(formsOf(en[key]).join(" ")));
    }
  });

  it("keeps the texts short that have little room", () => {
    expect([...messages.nextGame].length).toBeLessThanOrEqual(16);
    expect([...messages.hintRoundWon].length).toBeLessThanOrEqual(90);
  });

  it("fills every placeholder of every text", () => {
    const t = fivesTexts(code) as (key: keyof FivesMessages, params: Record<string, string | number>) => string;
    const params = Object.fromEntries(KEYS.flatMap((key) => namesIn(en[key])).map((name) => [name.slice(1, -1), "7"]));
    for (const key of KEYS) expect(t(key, { ...params, count: 3 }), key).not.toMatch(/[{}]/u);
  });

  if (code !== "en") it("is translated: its texts are not the English ones", () => {
    const same = KEYS.filter((key) => JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    expect(same.length, `still English: ${same.slice(0, 12).join(", ")}`).toBeLessThanOrEqual(KEYS.length * 0.06);
  });
});
