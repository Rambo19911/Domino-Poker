import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/update/en";
import { intlLocale } from "../../lib/text/translate";
import { updateMessagesOf, updateTexts } from "../../lib/update/texts";

const names = (text: string): string[] => (text.match(/\{\w+\}/gu) ?? []).sort();

describe.each(locales.map((entry) => entry.code as Locale))("update texts: %s", (code) => {
  const messages = updateMessagesOf(code);

  it("keeps the placeholders of the English texts", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      const [text, english] = [messages[key], en[key]].map((one) => (typeof one === "string" ? one : one.other)) as [string, string];
      expect(names(text), key).toEqual(names(english));
    }
  });

  it("has a plural form for every number of minutes, each naming the number", () => {
    const rules = new Intl.PluralRules(intlLocale(code));
    for (let count = 0; count <= 60; count += 1) expect(Object.keys(messages.minutesLeft)).toContain(rules.select(count));
    for (const form of Object.values(messages.minutesLeft)) expect(names(form)).toEqual(["{count}"]);
  });

  it("says only multiplayer waits for the update: a game against bots needs no server", () => {
    expect(messages.newGames).toMatch(/multi|daudzspēl|mitmik|daugelio|wieloosob|mehrspieler|flersp|monin|více hráčů|багатокорист|viac hráčov|többjátékos|сеткав/iu);
  });

  it("ends every sentence and leaves no brace behind", () => {
    const t = updateTexts(code);
    for (const text of [t("countdown", { time: "9:41" }), t("newGames"), t("startLater"), t("cancelled"), t("cancelledRefund"), t("roomGone"), t("minutesLeft", { count: 5 }), t("newsEmpty"), t("newsFailed")]) {
      expect(text).toMatch(/\.$/u);
      expect(text).not.toMatch(/[{}]/u);
    }
    expect(t("cancelledRefund").startsWith(t("cancelled"))).toBe(true);
  });
});

describe("Latvian minutes", () => {
  it("follow the number", () => {
    const t = updateTexts("lv");
    expect(t("minutesLeft", { count: 1 })).toBe("Atjauninājums pēc 1 minūtes.");
    expect(t("minutesLeft", { count: 5 })).toBe("Atjauninājums pēc 5 minūtēm.");
    expect(t("minutesLeft", { count: 10 })).toBe("Atjauninājums pēc 10 minūtēm.");
  });
});
