import { describe, expect, it } from "vitest";

import { cupMessagesOf, cupTexts } from "../../lib/cup/texts";
import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/cup/en";
import type { CupMessages } from "../../lib/locales/cup/types";
import { intlLocale, type Message, type PluralCategory } from "../../lib/text/translate";

const KEYS = Object.keys(en) as (keyof CupMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);
const FORMS: readonly PluralCategory[] = ["zero", "one", "two", "few", "many", "other"];

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();
const formsOf = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message));
const namesIn = (message: Message): string[] => [...new Set(formsOf(message).flatMap(placeholders))].sort();

describe.each(CODES)("cup texts: %s", (code) => {
  const messages = cupMessagesOf(code);

  it("has exactly the English keys", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
  });

  it("has a text where English has a text and plural forms where English has those", () => {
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
    for (let count = 0; count <= 1_000; count += 1) {
      needed.add(rules.select(count));
    }
    for (const key of KEYS) {
      const message = messages[key];
      if (typeof message === "string") continue;
      for (const category of needed) {
        expect(Object.keys(message), `${key} needs "${category}"`).toContain(category);
      }
      for (const form of Object.keys(message)) {
        expect(FORMS, `${key}.${form}`).toContain(form);
      }
    }
  });

  it("never marks a place itself: the one ordinal rule does (decision 33)", () => {
    for (const key of KEYS) {
      for (const text of formsOf(messages[key])) {
        expect(text, key).not.toMatch(/\{place\}(?:\.|°|º|-е|-є|e\b|:[ae]\b|st\b|nd\b|rd\b|th\b)/u);
      }
    }
  });

  it("words the button that takes the fee differently from the button that only asks", () => {
    // Only the button inside the confirmation sends the registration: it must say that it pays.
    expect(messages.confirmRegisterButton).not.toBe(messages.youRegisterButton);
  });

  it("fills every placeholder of every text", () => {
    const t = cupTexts(code);
    const params = { count: 3, ...Object.fromEntries(KEYS.flatMap((key) => namesIn(en[key])).map((name) => [name.slice(1, -1), "7"])) };
    for (const key of KEYS) {
      const text = (t as (key: keyof CupMessages, params: Record<string, string | number>) => string)(key, { ...params, count: 3 });
      expect(text, key).not.toMatch(/[{}]/u);
    }
  });

  it.skipIf(code === "en")("is translated: its texts are not the English ones", () => {
    const same = KEYS.filter((key) => JSON.stringify(messages[key]) === JSON.stringify(en[key]));
    expect(same.length, `still English: ${same.slice(0, 12).join(", ")}`).toBeLessThanOrEqual(KEYS.length * 0.06);
  });
});
