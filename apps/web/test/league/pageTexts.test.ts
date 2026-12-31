import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/leaguePage/en";
import type { LeaguePageMessages } from "../../lib/locales/leaguePage/types";
import { leaguePageMessagesOf, leaguePageTexts } from "../../lib/league/pageTexts";
import { leagueTexts } from "../../lib/league/texts";

/**
 * The texts only the public page about the weekly league has (its title, its description, its few labels), in every language of the
 * game. The rules are not here: they are the game's own texts.
 */

const KEYS = Object.keys(en) as (keyof LeaguePageMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();

describe.each(CODES)("the texts of the public page about the weekly league: %s", (code) => {
  const messages = leaguePageMessagesOf(code);

  it("has exactly the English keys, each a text with the placeholders English uses, no digit and no stray brace", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(messages[key].trim(), key).not.toBe("");
      expect(placeholders(messages[key]), key).toEqual(placeholders(en[key]));
      expect(messages[key].replace(/\{\w+\}/gu, ""), key).not.toMatch(/[{}\p{N}]/u);
    }
  });

  it("has titles and descriptions a search engine shows whole", () => {
    const t = leaguePageTexts(code);
    const names = { league: leagueTexts(code)("title"), site: "Domino Poker" };
    expect(t("title", names).length).toBeLessThanOrEqual(65);
    const { length } = t("description", names);
    expect(length).toBeGreaterThanOrEqual(50);
    expect(length).toBeLessThanOrEqual(160);
  });

  if (code !== "en") it("is translated: none of its texts is the English one", () => {
    for (const key of KEYS) expect(messages[key], key).not.toBe(en[key]);
  });
});

describe("the texts of the public page about the weekly league across the languages", () => {
  it("give every language its own title and its own description", () => {
    for (const key of ["title", "description"] as const) expect(new Set(CODES.map((code) => leaguePageMessagesOf(code)[key])).size, key).toBe(CODES.length);
  });
});
