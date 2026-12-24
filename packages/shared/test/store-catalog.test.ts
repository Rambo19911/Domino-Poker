import { describe, expect, it } from "vitest";

import { THEME_PRICE } from "../src/economy.js";
import {
  getStoreItem,
  hasAdvancedStats,
  hasMatchReview,
  hintsPerRound,
  ownedWithGrants,
  sageLevel,
  SAGE_ITEM_IDS,
  STORE_CATALOG,
  SUPPORT_HUMAN_ITEM_ID,
  THEME_SLUGS,
  themeItemId
} from "../src/store-catalog.js";

describe("store-catalog", () => {
  it("registers all 6 purchasable themes priced at THEME_PRICE", () => {
    // Filtrē pēc veida (katalogā ir arī citi preču tipi, piem. bot_assistant), nevis
    // pieņem, ka viss katalogs ir tēmas.
    const themes = STORE_CATALOG.filter((item) => item.kind === "theme");
    expect(themes).toHaveLength(THEME_SLUGS.length);
    expect(themes).toHaveLength(6);
    for (const item of themes) {
      expect(item.price).toBe(THEME_PRICE);
      expect(item.id).toMatch(/^theme\./);
    }
  });

  it("sells the Sage level by level, each behind the one before", () => {
    const levels = STORE_CATALOG.filter((item) => item.kind === "bot_assistant" && !item.retired);
    expect(levels.map(({ id, name, price, requires, hidden }) => [id, name, price, requires, hidden])).toEqual([
      ["bot.sage.apprentice", "Apprentice", 400_000, undefined, undefined],
      ["bot.sage.tactician", "Tactician", 900_000, "bot.sage.apprentice", undefined],
      ["bot.sage.the-sage", "The Sage", 1_700_000, "bot.sage.tactician", undefined],
      ["bot.sage.match-analyst", "Match Analyst", 2_500_000, "bot.sage.the-sage", undefined],
      ["bot.sage.grandmaster-lab", "Grandmaster Lab", 3_500_000, "bot.sage.match-analyst", undefined]
    ]);
  });

  it("sells the four packs of stickers", () => {
    const packs = STORE_CATALOG.filter((item) => item.kind === "sticker_pack");
    expect(packs.map(({ id, name, price, hidden }) => [id, name, price, hidden])).toEqual([
      ["stickers.moods", "Moods", 40_000, undefined],
      ["stickers.respect", "Respect", 80_000, undefined],
      ["stickers.attitude", "Attitude", 120_000, undefined],
      ["stickers.big-moments", "Big Moments", 200_000, undefined]
    ]);
  });

  it("no longer sells the Sage of before, which was bought whole", () => {
    expect(getStoreItem(SUPPORT_HUMAN_ITEM_ID)).toMatchObject({ kind: "bot_assistant", retired: true });
  });

  it("themeItemId maps a slug to its catalog id and getStoreItem round-trips", () => {
    for (const slug of THEME_SLUGS) {
      const id = themeItemId(slug);
      expect(id).toBe(`theme.${slug}`);
      expect(getStoreItem(id)?.id).toBe(id);
    }
  });

  it("getStoreItem returns undefined for unknown ids (server rejects with 400)", () => {
    expect(getStoreItem("theme.nope")).toBeUndefined();
    expect(getStoreItem("")).toBeUndefined();
    expect(getStoreItem("anything")).toBeUndefined();
  });

  it("has no two items with the same id", () => {
    const ids = STORE_CATALOG.map((item) => item.id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it("sells the themes, the backs, frames, emblems and banners, each with those of the four seasons, the materials, the titles, the nameplates, the sound packs, the slams, the victories, the stickers, the five levels of the Sage and the engravings; nothing is hidden", () => {
    const sold = STORE_CATALOG.filter((item) => !item.hidden && !item.retired);
    expect(sold.filter((item) => item.kind === "vault_tier")).toHaveLength(84);
    const visible = sold.filter((item) => item.kind !== "vault_tier").map((item) => item.name);
    expect(visible).toEqual([
      "Twilight",
      "Rain Drops",
      "Pop Out",
      "Confetti",
      "Bubbles",
      "Luminous",
      "Apprentice",
      "Tactician",
      "The Sage",
      "Match Analyst",
      "Grandmaster Lab",
      "Emerald Geometry",
      "Obsidian Hex",
      "Platinum Checker",
      "Crystal Prism",
      "Midnight Diamond",
      "Art Deco Brass",
      "Amethyst Royal",
      "Obsidian Circuit",
      "Royal Velvet",
      "Cosmic Constellation",
      "Golden Filigree",
      "Crimson Deco",
      "Sapphire Frost",
      "Emerald Scales",
      "Golden Sunburst",
      "Amber Oak",
      "Walnut",
      "Obsidian",
      "Jade",
      "Marble",
      "Crystal",
      "Forged Gold",
      "Brushed Steel",
      "Bronze Laurels",
      "Silver Filigree",
      "Casino Gold",
      "Emerald Circuit",
      "Amethyst Silver",
      "Obsidian Deco",
      "Clockwork",
      "Platinum Prism",
      "Royal Velvet Crown",
      "Molten Obsidian",
      "Cosmic Astrolabe",
      "Domino Sovereign",
      "Sapphire Frost",
      "Emerald Botanical",
      "Solar Eclipse",
      "Amber Oak",
      "Club Member",
      "Night Owl",
      "Cool Head",
      "Trump Hunter",
      "Bluff Artist",
      "Tile Alchemist",
      "High Roller",
      "Golden Hand",
      "Table Legend",
      "House Master",
      "Steel",
      "Emerald",
      "Amethyst",
      "Gold",
      "Aurora",
      "Classic Master",
      "Emerald Compass",
      "Constellation",
      "Royal Double Six",
      "Wisdom Owl",
      "Black Diamond",
      "Molten One-One",
      "Sovereign Seal",
      "Golden Crown",
      "Imperial Phoenix",
      "Winter Frost",
      "Spring Blossom",
      "Summer Sun",
      "Amber Oak",
      "Cosmic Club",
      "Obsidian Art Deco",
      "Royal Velvet",
      "Aurora",
      "Golden Vault",
      "Crystal Palace",
      "Emerald Sanctuary",
      "Imperial Eclipse",
      "Amber Oak",
      "Oak Table",
      "Marble Hall",
      "Casino Chips",
      "Crystal Chime",
      "Emerald Wave",
      "Golden Sparks",
      "Frost Shatter",
      "Phoenix Flame",
      "Nebula Portal",
      "Lightning",
      "Coin Rain",
      "Emerald Fireworks",
      "Moods",
      "Respect",
      "Attitude",
      "Big Moments"
    ]);
    expect(STORE_CATALOG.filter((item) => item.hidden)).toEqual([]);
  });

  it("gives every item a name and a price in whole coins", () => {
    for (const item of STORE_CATALOG) {
      expect(item.name.trim(), item.id).not.toBe("");
      expect(Number.isSafeInteger(item.price) && item.price > 0, item.id).toBe(true);
    }
  });
});

describe("the Sage's levels", () => {
  it.each<[string, readonly string[], number, number]>([
    ["nothing", ["theme.rain"], 0, 0],
    ["the first level", ["bot.sage.apprentice"], 1, 1],
    ["two levels", ["bot.sage.tactician", "bot.sage.apprentice"], 2, 2],
    ["three levels", ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage"], 3, 3],
    ["the Sage of before", [SUPPORT_HUMAN_ITEM_ID], 3, 3],
    ["the Sage of before and the fourth level", [SUPPORT_HUMAN_ITEM_ID, "bot.sage.match-analyst"], 4, 3],
    ["all five levels", ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst", "bot.sage.grandmaster-lab"], 5, 3]
  ])("owning %s", (_what, owned, level, hints) => {
    expect(sageLevel(owned)).toBe(level);
    expect(hintsPerRound(owned)).toBe(hints);
  });

  it("opens the review of a finished game with the fourth level, and the advanced statistics with the fifth", () => {
    const levels = [...SAGE_ITEM_IDS];
    const upTo = (level: number): readonly string[] => levels.slice(0, level);
    expect([0, 1, 2, 3, 4, 5].filter((level) => hasMatchReview(upTo(level)))).toEqual([4, 5]);
    expect([0, 1, 2, 3, 4, 5].filter((level) => hasAdvancedStats(upTo(level)))).toEqual([5]);
    expect(hasMatchReview([SUPPORT_HUMAN_ITEM_ID])).toBe(false);
    expect(hasMatchReview([SUPPORT_HUMAN_ITEM_ID, "bot.sage.match-analyst"])).toBe(true);
  });

  it("gives the owner of the Sage of before its first three levels, and nobody else anything", () => {
    expect(ownedWithGrants(["theme.rain", SUPPORT_HUMAN_ITEM_ID])).toEqual([
      "theme.rain",
      SUPPORT_HUMAN_ITEM_ID,
      "bot.sage.apprentice",
      "bot.sage.tactician",
      "bot.sage.the-sage"
    ]);
    expect(ownedWithGrants(["theme.rain", "bot.sage.apprentice"])).toEqual(["theme.rain", "bot.sage.apprentice"]);
  });
});
