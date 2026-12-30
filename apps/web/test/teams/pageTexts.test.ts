import { describe, expect, it } from "vitest";

import { locales, type Locale } from "../../lib/i18n";
import { en } from "../../lib/locales/teamsPage/en";
import type { TeamsPageMessages } from "../../lib/locales/teamsPage/types";
import { teamsPageMessagesOf, teamsPageTexts } from "../../lib/teams/pageTexts";

/**
 * The texts only the public page about Teams has (its title, its description, its few labels), in every language of the
 * game. The rules and the words of the scenes are not here: they are the game's own texts.
 */

const KEYS = Object.keys(en) as (keyof TeamsPageMessages)[];
const CODES = locales.map((entry) => entry.code as Locale);

const placeholders = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu) ?? [])].sort();

describe.each(CODES)("the texts of the public page about Teams: %s", (code) => {
  const messages = teamsPageMessagesOf(code);

  it("has exactly the English keys, each a text with the placeholders English uses, no digit and no stray brace", () => {
    expect(Object.keys(messages).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) {
      expect(messages[key].trim(), key).not.toBe("");
      expect(placeholders(messages[key]), key).toEqual(placeholders(en[key]));
      expect(messages[key].replace(/\{\w+\}/gu, ""), key).not.toMatch(/[{}\p{N}]/u);
    }
  });

  it("never translates the name Teams", () => {
    for (const key of KEYS.filter((one) => en[one].includes("Teams"))) expect(messages[key], key).toContain("Teams");
  });

  it("has titles and descriptions a search engine shows whole", () => {
    const t = teamsPageTexts(code);
    expect(t("title", { site: "Domino Poker" }).length).toBeLessThanOrEqual(65);
    const { length } = t("description", { site: "Domino Poker" });
    expect(length).toBeGreaterThanOrEqual(50);
    expect(length).toBeLessThanOrEqual(160);
  });

  if (code !== "en") it("is translated: none of its texts is the English one", () => {
    for (const key of KEYS) expect(messages[key], key).not.toBe(en[key]);
  });
});

describe("the texts of the public page about Teams across the languages", () => {
  it("give every language its own title and its own description", () => {
    for (const key of ["title", "description"] as const) expect(new Set(CODES.map((code) => teamsPageMessagesOf(code)[key])).size, key).toBe(CODES.length);
  });
});
