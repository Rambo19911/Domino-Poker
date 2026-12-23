import { STORE_CATALOG, type StoreItem } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { filledTabs, SHOP_ITEMS, SHOP_TABS } from "../../lib/store/shopTabs";

/** A tab and its sections, as `tiles: tile_material, tile_back`. */
const outline = (items: readonly StoreItem[]): string[] =>
  filledTabs(items).map((tab) => `${tab.id}: ${tab.sections.map((section) => section.kind).join(", ")}`);

describe("the store's tabs", () => {
  it("have one place for every kind of item there is", () => {
    const places = SHOP_TABS.flatMap((tab) => tab.sections.map((section) => section.kind));
    expect(new Set(places).size).toBe(places.length);
    expect(places).toEqual(expect.arrayContaining([...new Set(STORE_CATALOG.map((item) => item.kind))]));
  });

  it("show what is on sale, all five levels of the Sage among it", () => {
    expect(outline(SHOP_ITEMS)).toEqual(["tiles: vault_tier, tile_material, tile_back", "identity: avatar_frame, title, nameplate, banner", "table: theme, medallion, slam_fx, victory_fx, sound_pack, sticker_pack", "advisor: bot_assistant"]);
    const names = SHOP_ITEMS.map((item) => item.name);
    expect(names).toHaveLength(88 + 84);
    expect(names).toEqual(expect.arrayContaining(["Twilight", "Rain Drops", "Pop Out", "Confetti", "Bubbles", "Luminous", "Apprentice", "Tactician", "The Sage", "Match Analyst", "Grandmaster Lab"]));
    expect(SHOP_ITEMS.filter((item) => item.kind === "tile_material").map((item) => item.name)).toEqual(["Walnut", "Obsidian", "Jade", "Marble", "Crystal", "Forged Gold"]);
    // No back, no frame and no banner of a season: those come with their season.
    expect(SHOP_ITEMS.filter((item) => item.kind === "tile_back").map((item) => item.name)).toEqual([
      "Emerald Geometry", "Obsidian Hex", "Platinum Checker", "Crystal Prism", "Midnight Diamond", "Art Deco Brass",
      "Amethyst Royal", "Obsidian Circuit", "Royal Velvet", "Cosmic Constellation", "Golden Filigree", "Crimson Deco"
    ]);
    expect(SHOP_ITEMS.filter((item) => item.kind === "avatar_frame").map((item) => item.name)).toEqual([
      "Brushed Steel", "Bronze Laurels", "Silver Filigree", "Casino Gold", "Emerald Circuit",
      "Amethyst Silver", "Obsidian Deco", "Clockwork", "Platinum Prism",
      "Royal Velvet Crown", "Molten Obsidian", "Cosmic Astrolabe", "Domino Sovereign"
    ]);
    expect(SHOP_ITEMS.filter((item) => item.kind === "banner").map((item) => item.name)).toEqual(["Cosmic Club", "Obsidian Art Deco", "Royal Velvet", "Aurora", "Golden Vault"]);
    expect(SHOP_ITEMS.map((item) => item.id)).not.toContain("bot.supportHuman");
  });

  it("keep their order and leave out a tab or a section without items", () => {
    expect(outline(STORE_CATALOG)).toEqual([
      "tiles: vault_tier, tile_material, tile_back",
      "identity: avatar_frame, title, nameplate, banner",
      "table: theme, medallion, slam_fx, victory_fx, sound_pack, sticker_pack",
      "advisor: bot_assistant"
    ]);
    expect(outline([])).toEqual([]);
  });

  it("lose no item on the way", () => {
    const shown = filledTabs(STORE_CATALOG).flatMap((tab) => tab.sections.flatMap((section) => section.items));
    expect(new Set(shown)).toEqual(new Set(STORE_CATALOG));
  });
});
