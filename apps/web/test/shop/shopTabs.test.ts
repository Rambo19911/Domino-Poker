import { CRYSTAL_BONUSES, SEASON_SETS, STORE_CATALOG, type SeasonId, type StoreItem } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { Shopper } from "../../lib/store/itemState";
import { filledTabs, onShow, setsOnShow, SHOP_GOODS, SHOP_ITEMS, SHOP_TABS } from "../../lib/store/shopTabs";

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
    expect(names).toHaveLength(104 + 84);
    expect(names).toEqual(expect.arrayContaining(["Twilight", "Rain Drops", "Pop Out", "Confetti", "Bubbles", "Luminous", "Apprentice", "Tactician", "The Sage", "Match Analyst", "Grandmaster Lab"]));
    expect(SHOP_ITEMS.filter((item) => item.kind === "tile_material").map((item) => item.name)).toEqual(["Walnut", "Obsidian", "Jade", "Marble", "Crystal", "Forged Gold"]);
    expect(SHOP_ITEMS.filter((item) => item.kind === "tile_back").map((item) => item.name)).toEqual([
      "Emerald Geometry", "Obsidian Hex", "Platinum Checker", "Crystal Prism", "Midnight Diamond", "Art Deco Brass",
      "Amethyst Royal", "Obsidian Circuit", "Royal Velvet", "Cosmic Constellation", "Golden Filigree", "Crimson Deco",
      "Sapphire Frost", "Emerald Scales", "Golden Sunburst", "Amber Oak"
    ]);
    expect(SHOP_ITEMS.filter((item) => item.kind === "avatar_frame").map((item) => item.name)).toEqual([
      "Brushed Steel", "Bronze Laurels", "Silver Filigree", "Casino Gold", "Emerald Circuit",
      "Amethyst Silver", "Obsidian Deco", "Clockwork", "Platinum Prism",
      "Royal Velvet Crown", "Molten Obsidian", "Cosmic Astrolabe", "Domino Sovereign",
      "Sapphire Frost", "Emerald Botanical", "Solar Eclipse", "Amber Oak"
    ]);
    expect(SHOP_ITEMS.filter((item) => item.kind === "banner").map((item) => item.name)).toEqual(["Cosmic Club", "Obsidian Art Deco", "Royal Velvet", "Aurora", "Golden Vault", "Crystal Palace", "Emerald Sanctuary", "Imperial Eclipse", "Amber Oak"]);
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

  it("show what the crystal of a team opens after what is on sale, each among those of its kind, and the two new kinds by themselves", () => {
    expect(outline(SHOP_GOODS)).toEqual([
      "tiles: vault_tier, tile_material, tile_back",
      "identity: avatar_frame, title, nameplate, banner",
      "table: theme, medallion, slam_fx, victory_fx, entrance, sound_pack, sticker_pack, eye",
      "advisor: bot_assistant"
    ]);
    const sections = filledTabs(SHOP_GOODS).flatMap((tab) => tab.sections);
    for (const { id, kind } of CRYSTAL_BONUSES) expect(sections.find((section) => section.kind === kind)!.items.at(-1)!.id).toBe(id);
    // What is sold, and what the cheapest of it costs, does not change by them.
    expect(SHOP_ITEMS.every(({ price }) => price > 0)).toBe(true);
  });

  it("lose no item on the way", () => {
    const shown = filledTabs(STORE_CATALOG).flatMap((tab) => tab.sections.flatMap((section) => section.items));
    expect(new Set(shown)).toEqual(new Set(STORE_CATALOG));
  });

  it("have the club last, while there is a season's collection for it", () => {
    expect(filledTabs(SHOP_ITEMS, true).map(({ id }) => id)).toEqual(["tiles", "identity", "table", "advisor", "club"]);
  });
});

describe("the goods of the seasons", () => {
  const seasonal = (shown: readonly StoreItem[]) => shown.filter((item) => item.season !== undefined).map(({ id }) => id);

  it("are on show in their season alone, or to who owns them", () => {
    expect(seasonal(onShow(SHOP_ITEMS, { season: "winter", owned: [], pickedId: undefined }))).toEqual(["back.sapphire-frost", "frame.sapphire-frost", "emblem.snowflake", "banner.crystal-palace"]);
    expect(seasonal(onShow(SHOP_ITEMS, { season: undefined, owned: null, pickedId: undefined }))).toEqual([]);
    expect(seasonal(onShow(SHOP_ITEMS, { season: undefined, owned: ["banner.eclipse"], pickedId: undefined }))).toEqual(["banner.eclipse"]);
  });

  it("stay while they are looked at, though the season ended meanwhile", () => {
    expect(seasonal(onShow(SHOP_ITEMS, { season: undefined, owned: [], pickedId: "frame.botanical" }))).toEqual(["frame.botanical"]);
  });

  it("without Teams, what a crystal opens is shown to who has it, and to nobody else", () => {
    const crystals = (shown: readonly StoreItem[]) => shown.flatMap(({ id }) => (CRYSTAL_BONUSES.some((bonus) => bonus.id === id) ? [id] : []));
    const [first] = CRYSTAL_BONUSES;
    const nothing = { season: undefined, owned: null, pickedId: undefined };
    expect(crystals(onShow(SHOP_GOODS, nothing))).toHaveLength(10);
    expect(crystals(onShow(SHOP_GOODS, { ...nothing, areTeamsOn: false }))).toEqual([]);
    expect(crystals(onShow(SHOP_GOODS, { ...nothing, areTeamsOn: false, owned: [first!.id] }))).toEqual([first!.id]);
    expect(onShow(SHOP_ITEMS, { ...nothing, areTeamsOn: false })).toEqual(onShow(SHOP_ITEMS, nothing));
  });

  it("take nothing else away", () => {
    const shown = onShow(SHOP_ITEMS, { season: undefined, owned: [], pickedId: undefined });
    expect(shown).toEqual(SHOP_ITEMS.filter((item) => item.season === undefined));
  });
});

describe("the seasons' whole collections", () => {
  const LOOKS = ["winter", "spring"] as const;
  const shown = (has: Partial<Shopper>, { ready = LOOKS, pickedId }: { readonly ready?: readonly SeasonId[]; readonly pickedId?: string } = {}) =>
    setsOnShow({ signedIn: true, balance: 0, owned: [], loadout: {}, season: "winter", ...has }, ready, pickedId).map(({ season, item, set }) => `${season} ${item.id} ${set.have}`);

  it("are on show in their season alone, or to who owns a part of them", () => {
    expect(shown({})).toEqual(["winter reward.theme.winter 0"]);
    expect(shown({ season: "summer" })).toEqual([]);
    expect(shown({ season: undefined })).toEqual([]);
    expect(shown({ season: "summer", owned: ["frame.botanical"] })).toEqual(["spring reward.theme.spring 1"]);
    expect(shown({ owned: SEASON_SETS.spring })).toEqual(["winter reward.theme.winter 0", "spring reward.theme.spring 4"]);
  });

  it("stay while they are looked at, though the season ended meanwhile", () => {
    expect(shown({ season: "summer" }, { pickedId: "reward.theme.spring" })).toEqual(["spring reward.theme.spring 0"]);
  });

  it("wait until the look of the season is ready, and until it is known what is owned", () => {
    expect(shown({ owned: SEASON_SETS.winter }, { ready: [], pickedId: "reward.theme.winter" })).toEqual([]);
    expect(shown({ owned: null }, { pickedId: "reward.theme.winter" })).toEqual([]);
  });
});
