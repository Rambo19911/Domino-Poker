/**
 * Veikala katalogs — VIENĪGAIS autoritatīvais pērkamo preču + cenu avots. Importē GAN
 * serveris (validē itemId + cenu pirkumā), GAN web (rāda cenu/slēdzeni). Nedublēt cenas.
 *
 * Īpašumtiesības tiek ATVASINĀTAS no `coin_ledger` (reason atkarīgs no preces veida, sk.
 * servera `PURCHASE_REASON`; ref = itemId) ar `UNIQUE(user_id, reason, ref)` → katra prece
 * pieder reizi, pirkums = viena atomiska ledger rinda (debets UN "grants" vienlaikus). Nav atsevišķas inventāra tabulas.
 */

import { MAX_HINTS_PER_ROUND, THEME_PRICE } from "./economy.js";
import { VAULT_ITEMS } from "./vault.js";

export type StoreItemKind =
  | "theme"
  | "bot_assistant"
  | "tile_back"
  | "tile_material"
  | "avatar_frame"
  | "title"
  | "nameplate"
  | "medallion"
  | "banner"
  | "sound_pack"
  | "slam_fx"
  | "victory_fx"
  | "sticker_pack"
  | "vault_tier"
  | "entrance"
  | "eye";

/** The kinds the store sells. The other two are only opened by the crystal of a team. */
export type SoldKind = Exclude<StoreItemKind, "entrance" | "eye">;

export type SeasonId = "winter" | "spring" | "summer" | "autumn";

export interface StoreItem {
  /** Stabils kataloga id (= ledger `ref`). Tēmām: `theme.<slug>`. */
  readonly id: string;
  readonly kind: StoreItemKind;
  /** English name, the same in every language. */
  readonly name: string;
  /** Cena monētās (veseli skaitļi). */
  readonly price: number;
  /** Id of another item the player must own first. */
  readonly requires?: string;
  /** Sold only in this season; once bought it is owned for good. */
  readonly season?: SeasonId;
  /** Not ready yet: neither shown nor sold. */
  readonly hidden?: true;
  /** No longer sold, but still works for its owners. */
  readonly retired?: true;
}

/** An item that is sold. */
export interface SoldItem extends StoreItem {
  readonly kind: SoldKind;
}

/** Pērkamo tēmu slugi — atbilst web `ThemeId` ne-bezmaksas tēmām (Default ir bezmaksas, nav šeit). */
export const THEME_SLUGS = [
  "twilight",
  "rain",
  "pop-out",
  "confetti",
  "bubbles",
  "luminous"
] as const;

export type ThemeSlug = (typeof THEME_SLUGS)[number];

const THEME_NAMES: Readonly<Record<ThemeSlug, string>> = {
  twilight: "Twilight",
  rain: "Rain Drops",
  "pop-out": "Pop Out",
  confetti: "Confetti",
  bubbles: "Bubbles",
  luminous: "Luminous"
};

/** Tēmas kataloga `itemId` no sluga (= ledger `ref`). */
export function themeItemId(slug: ThemeSlug): string {
  return `theme.${slug}`;
}

/**
 * The Sage as it was sold before it had levels: bought whole, for 5,000,000. Its owners keep
 * it (`ownedWithGrants`), and pages opened before the levels came still look for this id.
 */
export const SUPPORT_HUMAN_ITEM_ID = "bot.supportHuman";

export const STORE_CATALOG: readonly SoldItem[] = [
  ...THEME_SLUGS.map((slug) => ({
    id: themeItemId(slug),
    kind: "theme" as const,
    name: THEME_NAMES[slug],
    price: THEME_PRICE
  })),

  { id: SUPPORT_HUMAN_ITEM_ID, kind: "bot_assistant", name: "The Sage", price: 5_000_000, retired: true },
  { id: "bot.sage.apprentice", kind: "bot_assistant", name: "Apprentice", price: 400_000 },
  { id: "bot.sage.tactician", kind: "bot_assistant", name: "Tactician", price: 900_000, requires: "bot.sage.apprentice" },
  { id: "bot.sage.the-sage", kind: "bot_assistant", name: "The Sage", price: 1_700_000, requires: "bot.sage.tactician" },
  { id: "bot.sage.match-analyst", kind: "bot_assistant", name: "Match Analyst", price: 2_500_000, requires: "bot.sage.the-sage" },
  { id: "bot.sage.grandmaster-lab", kind: "bot_assistant", name: "Grandmaster Lab", price: 3_500_000, requires: "bot.sage.match-analyst" },

  { id: "back.emerald-geometry", kind: "tile_back", name: "Emerald Geometry", price: 8_000 },
  { id: "back.obsidian-hex", kind: "tile_back", name: "Obsidian Hex", price: 20_000 },
  { id: "back.platinum-checker", kind: "tile_back", name: "Platinum Checker", price: 35_000 },
  { id: "back.crystal-prism", kind: "tile_back", name: "Crystal Prism", price: 50_000 },
  { id: "back.midnight-diamond", kind: "tile_back", name: "Midnight Diamond", price: 75_000 },
  { id: "back.art-deco-brass", kind: "tile_back", name: "Art Deco Brass", price: 100_000 },
  { id: "back.amethyst-royal", kind: "tile_back", name: "Amethyst Royal", price: 125_000 },
  { id: "back.obsidian-circuit", kind: "tile_back", name: "Obsidian Circuit", price: 150_000 },
  { id: "back.royal-velvet", kind: "tile_back", name: "Royal Velvet", price: 200_000 },
  { id: "back.cosmic-constellation", kind: "tile_back", name: "Cosmic Constellation", price: 250_000 },
  { id: "back.golden-filigree", kind: "tile_back", name: "Golden Filigree", price: 350_000 },
  { id: "back.crimson-deco", kind: "tile_back", name: "Crimson Deco", price: 450_000 },
  { id: "back.sapphire-frost", kind: "tile_back", name: "Sapphire Frost", price: 250_000, season: "winter" },
  { id: "back.emerald-scales", kind: "tile_back", name: "Emerald Scales", price: 250_000, season: "spring" },
  { id: "back.golden-sunburst", kind: "tile_back", name: "Golden Sunburst", price: 250_000, season: "summer" },
  { id: "back.amber-oak", kind: "tile_back", name: "Amber Oak", price: 250_000, season: "autumn" },

  { id: "mat.walnut", kind: "tile_material", name: "Walnut", price: 50_000 },
  { id: "mat.obsidian", kind: "tile_material", name: "Obsidian", price: 150_000 },
  { id: "mat.jade", kind: "tile_material", name: "Jade", price: 300_000 },
  { id: "mat.marble", kind: "tile_material", name: "Marble", price: 600_000 },
  { id: "mat.crystal", kind: "tile_material", name: "Crystal", price: 1_000_000 },
  { id: "mat.gold", kind: "tile_material", name: "Forged Gold", price: 1_500_000 },

  { id: "frame.brushed-steel", kind: "avatar_frame", name: "Brushed Steel", price: 15_000 },
  { id: "frame.bronze-laurels", kind: "avatar_frame", name: "Bronze Laurels", price: 40_000 },
  { id: "frame.silver-filigree", kind: "avatar_frame", name: "Silver Filigree", price: 75_000 },
  { id: "frame.gold-casino", kind: "avatar_frame", name: "Casino Gold", price: 125_000 },
  { id: "frame.emerald-circuit", kind: "avatar_frame", name: "Emerald Circuit", price: 175_000 },
  { id: "frame.amethyst-silver", kind: "avatar_frame", name: "Amethyst Silver", price: 225_000 },
  { id: "frame.obsidian-deco", kind: "avatar_frame", name: "Obsidian Deco", price: 275_000 },
  { id: "frame.clockwork", kind: "avatar_frame", name: "Clockwork", price: 325_000 },
  { id: "frame.platinum-prism", kind: "avatar_frame", name: "Platinum Prism", price: 375_000 },
  { id: "frame.royal-velvet", kind: "avatar_frame", name: "Royal Velvet Crown", price: 450_000 },
  { id: "frame.molten-obsidian", kind: "avatar_frame", name: "Molten Obsidian", price: 550_000 },
  { id: "frame.astrolabe", kind: "avatar_frame", name: "Cosmic Astrolabe", price: 700_000 },
  { id: "frame.domino-sovereign", kind: "avatar_frame", name: "Domino Sovereign", price: 1_000_000 },
  { id: "frame.sapphire-frost", kind: "avatar_frame", name: "Sapphire Frost", price: 300_000, season: "winter" },
  { id: "frame.botanical", kind: "avatar_frame", name: "Emerald Botanical", price: 300_000, season: "spring" },
  { id: "frame.solar-eclipse", kind: "avatar_frame", name: "Solar Eclipse", price: 300_000, season: "summer" },
  { id: "frame.amber-oak", kind: "avatar_frame", name: "Amber Oak", price: 300_000, season: "autumn" },

  { id: "title.club-member", kind: "title", name: "Club Member", price: 10_000 },
  { id: "title.night-owl", kind: "title", name: "Night Owl", price: 20_000 },
  { id: "title.cool-head", kind: "title", name: "Cool Head", price: 30_000 },
  { id: "title.trump-hunter", kind: "title", name: "Trump Hunter", price: 45_000 },
  { id: "title.bluff-artist", kind: "title", name: "Bluff Artist", price: 60_000 },
  { id: "title.tile-alchemist", kind: "title", name: "Tile Alchemist", price: 80_000 },
  { id: "title.high-roller", kind: "title", name: "High Roller", price: 120_000 },
  { id: "title.golden-hand", kind: "title", name: "Golden Hand", price: 160_000 },
  { id: "title.table-legend", kind: "title", name: "Table Legend", price: 220_000 },
  { id: "title.house-master", kind: "title", name: "House Master", price: 300_000 },

  { id: "plate.steel", kind: "nameplate", name: "Steel", price: 50_000 },
  { id: "plate.emerald", kind: "nameplate", name: "Emerald", price: 100_000 },
  { id: "plate.amethyst", kind: "nameplate", name: "Amethyst", price: 200_000 },
  { id: "plate.gold", kind: "nameplate", name: "Gold", price: 400_000 },
  { id: "plate.aurora", kind: "nameplate", name: "Aurora", price: 800_000 },

  { id: "emblem.classic-master", kind: "medallion", name: "Classic Master", price: 75_000 },
  { id: "emblem.compass", kind: "medallion", name: "Emerald Compass", price: 125_000 },
  { id: "emblem.constellation", kind: "medallion", name: "Constellation", price: 175_000 },
  { id: "emblem.double-six", kind: "medallion", name: "Royal Double Six", price: 225_000 },
  { id: "emblem.owl", kind: "medallion", name: "Wisdom Owl", price: 275_000 },
  { id: "emblem.black-diamond", kind: "medallion", name: "Black Diamond", price: 350_000 },
  { id: "emblem.molten-one", kind: "medallion", name: "Molten One-One", price: 400_000 },
  { id: "emblem.vip-seal", kind: "medallion", name: "Sovereign Seal", price: 475_000 },
  { id: "emblem.golden-crown", kind: "medallion", name: "Golden Crown", price: 550_000 },
  { id: "emblem.phoenix", kind: "medallion", name: "Imperial Phoenix", price: 650_000 },
  { id: "emblem.snowflake", kind: "medallion", name: "Winter Frost", price: 250_000, season: "winter" },
  { id: "emblem.spring", kind: "medallion", name: "Spring Blossom", price: 250_000, season: "spring" },
  { id: "emblem.summer", kind: "medallion", name: "Summer Sun", price: 250_000, season: "summer" },
  { id: "emblem.amber-oak", kind: "medallion", name: "Amber Oak", price: 250_000, season: "autumn" },

  { id: "banner.cosmic-club", kind: "banner", name: "Cosmic Club", price: 40_000 },
  { id: "banner.art-deco", kind: "banner", name: "Obsidian Art Deco", price: 80_000 },
  { id: "banner.highroller", kind: "banner", name: "Royal Velvet", price: 130_000 },
  { id: "banner.aurora", kind: "banner", name: "Aurora", price: 190_000 },
  { id: "banner.vault", kind: "banner", name: "Golden Vault", price: 300_000 },
  { id: "banner.crystal-palace", kind: "banner", name: "Crystal Palace", price: 150_000, season: "winter" },
  { id: "banner.sanctuary", kind: "banner", name: "Emerald Sanctuary", price: 150_000, season: "spring" },
  { id: "banner.eclipse", kind: "banner", name: "Imperial Eclipse", price: 150_000, season: "summer" },
  { id: "banner.amber-oak", kind: "banner", name: "Amber Oak", price: 150_000, season: "autumn" },

  { id: "sound.wood", kind: "sound_pack", name: "Oak Table", price: 75_000 },
  { id: "sound.marble", kind: "sound_pack", name: "Marble Hall", price: 150_000 },
  { id: "sound.chips", kind: "sound_pack", name: "Casino Chips", price: 250_000 },
  { id: "sound.crystal", kind: "sound_pack", name: "Crystal Chime", price: 400_000 },

  { id: "slam.emerald-wave", kind: "slam_fx", name: "Emerald Wave", price: 150_000 },
  { id: "slam.gold-sparks", kind: "slam_fx", name: "Golden Sparks", price: 200_000 },
  { id: "slam.frost", kind: "slam_fx", name: "Frost Shatter", price: 400_000 },
  { id: "slam.phoenix", kind: "slam_fx", name: "Phoenix Flame", price: 500_000 },
  { id: "slam.nebula", kind: "slam_fx", name: "Nebula Portal", price: 700_000 },
  { id: "slam.lightning", kind: "slam_fx", name: "Lightning", price: 800_000 },

  { id: "victory.coin-rain", kind: "victory_fx", name: "Coin Rain", price: 300_000 },
  { id: "victory.fireworks", kind: "victory_fx", name: "Emerald Fireworks", price: 500_000 },

  { id: "stickers.moods", kind: "sticker_pack", name: "Moods", price: 40_000 },
  { id: "stickers.respect", kind: "sticker_pack", name: "Respect", price: 80_000 },
  { id: "stickers.attitude", kind: "sticker_pack", name: "Attitude", price: 120_000 },
  { id: "stickers.big-moments", kind: "sticker_pack", name: "Big Moments", price: 200_000 },

  ...VAULT_ITEMS
];

/** Kataloga prece pēc id, vai `undefined`, ja nezināma (serveris noraida pirkumu ar 400). */
export function getStoreItem(
  id: string,
  catalog: readonly SoldItem[] = STORE_CATALOG
): SoldItem | undefined {
  return catalog.find((item) => item.id === id);
}

/** The levels of the Sage, the first at the start; each has its own item. */
export const SAGE_ITEM_IDS = ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst", "bot.sage.grandmaster-lab"] as const;

/** Items that come with one that is owned, for nothing. */
const GRANTS: ReadonlyMap<string, readonly string[]> = new Map([
  [SUPPORT_HUMAN_ITEM_ID, SAGE_ITEM_IDS.slice(0, 3)]
]);

/** What the player owns, given what they bought (`/store/owned`): ask this, not the list, whether an item is theirs. */
export function ownedWithGrants(bought: readonly string[]): readonly string[] {
  return [...new Set([...bought, ...bought.flatMap((id) => GRANTS.get(id) ?? [])])];
}

const SAGE_LEVELS = [5, 4, 3, 2, 1] as const;

/** The highest level of the Sage the player owns; 0 for none. */
export function sageLevel(bought: readonly string[]): 0 | (typeof SAGE_LEVELS)[number] {
  const owned = ownedWithGrants(bought);
  return SAGE_LEVELS.find((level) => owned.includes(SAGE_ITEM_IDS[level - 1]!)) ?? 0;
}

/** How many hints the player may ask for in a round, alone or with others: one for each level up to the third. */
export function hintsPerRound(bought: readonly string[]): number {
  return Math.min(sageLevel(bought), MAX_HINTS_PER_ROUND);
}

/** Whether the player may have their finished games reviewed: that comes with the fourth level of the Sage. */
export function hasMatchReview(bought: readonly string[]): boolean {
  return sageLevel(bought) >= 4;
}

/** Whether the player may see the advanced statistics: they come with the last level of the Sage. */
export function hasAdvancedStats(bought: readonly string[]): boolean {
  return sageLevel(bought) === 5;
}
