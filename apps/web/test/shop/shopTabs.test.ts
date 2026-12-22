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

  it("show what is on sale, and the levels of the Sage still to come", () => {
    expect(outline(SHOP_ITEMS)).toEqual(["table: theme", "advisor: bot_assistant"]);
    expect(SHOP_ITEMS.map((item) => item.name)).toEqual(["Twilight", "Rain Drops", "Pop Out", "Confetti", "Bubbles", "Luminous", "Apprentice", "Tactician", "The Sage", "Match Analyst", "Grandmaster Lab"]);
    expect(SHOP_ITEMS.map((item) => item.id)).not.toContain("bot.supportHuman");
  });

  it("keep their order and leave out a tab or a section without items", () => {
    expect(outline(STORE_CATALOG)).toEqual([
      "tiles: tile_material, tile_back",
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
