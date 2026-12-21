import { describe, expect, it } from "vitest";

import { classicMessagesOf, classicTexts } from "../../lib/classic/texts";
import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/classic/en";
import type { ClassicMessages } from "../../lib/locales/classic/types";
import { intlLocale, type Message, type PluralCategory } from "../../lib/text/translate";

const KEYS = Object.keys(en) as (keyof ClassicMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);
const FORMS: readonly PluralCategory[] = ["zero", "one", "two", "few", "many", "other"];

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();
const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const namesIn = (message: Message): string[] => [...new Set(formsOf(message).flatMap(placeholders))].sort();

describe.each(CODES)("Classic texts: %s", (code) => {
  const messages = classicMessagesOf(code);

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
      const message = messages[key];
      if (typeof message === "string") {
        expect(placeholders(message), key).toEqual(namesIn(en[key]));
      } else {
        expect(placeholders(message.other), `${key}.other`).toEqual(namesIn(en[key]));
        for (const form of formsOf(message)) {
          expect(namesIn(en[key]), key).toEqual(expect.arrayContaining(placeholders(form)));
        }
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
    const naming = KEYS.filter((key) => formsOf(en[key]).some((text) => text.includes("Classic Domino")));
    expect(naming.length).toBeGreaterThan(0);
    for (const key of naming) {
      for (const text of formsOf(messages[key])) expect(text, key).toContain("Classic Domino");
    }
  });

  it("types no number into the texts of the wheel, the rules dialog, the leaderboard and the profile: they come from the configuration", () => {
    const given = KEYS.filter((key) => /^(switch|tagline|fewer|more|about|guide|lb|stat)/u.test(key));
    expect(given).toEqual(expect.arrayContaining(["switchGame", "guideDeal", "guideRoomsIdle", "guideCoinsPot", "lbRule", "statRatedNeed"]));
    for (const key of given) {
      for (const text of formsOf(messages[key])) expect(text.replace(/\{\w+\}/gu, ""), key).not.toMatch(/\d/u);
    }
  });

  it("fills every placeholder of every text", () => {
    const t = classicTexts(code) as (key: keyof ClassicMessages, params: Record<string, string | number>) => string;
    const params = Object.fromEntries(KEYS.flatMap((key) => namesIn(en[key])).map((name) => [name.slice(1, -1), "7"]));
    for (const key of KEYS) expect(t(key, { ...params, count: 3 }), key).not.toMatch(/[{}]/u);
  });

  it.skipIf(code === "en")("is translated: its texts are not the English ones", () => {
    const same = KEYS.filter((key) => JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    expect(same.length, `still English: ${same.slice(0, 12).join(", ")}`).toBeLessThanOrEqual(KEYS.length * 0.06);
  });
});
