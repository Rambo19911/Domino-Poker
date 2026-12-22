/**
 * Veikala katalogs — VIENĪGAIS autoritatīvais pērkamo preču + cenu avots. Importē GAN
 * serveris (validē itemId + cenu pirkumā), GAN web (rāda cenu/slēdzeni). Nedublēt cenas.
 *
 * Īpašumtiesības tiek ATVASINĀTAS no `coin_ledger` (reason atkarīgs no preces veida, sk.
 * servera `PURCHASE_REASON`; ref = itemId) ar `UNIQUE(user_id, reason, ref)` → katra prece
 * pieder reizi, pirkums = viena atomiska ledger rinda (debets UN "grants" vienlaikus). Nav atsevišķas inventāra tabulas.
 */

import { MAX_HINTS_PER_ROUND, THEME_PRICE } from "./economy.js";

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
  | "vault_tier";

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

export const STORE_CATALOG: readonly StoreItem[] = [
  ...THEME_SLUGS.map((slug) => ({
    id: themeItemId(slug),
    kind: "theme" as const,
    name: THEME_NAMES[slug],
    price: THEME_PRICE
  })),

  { id: SUPPORT_HUMAN_ITEM_ID, kind: "bot_assistant", name: "The Sage", price: 5_000_000, retired: true },
  { id: "bot.sage.1", kind: "bot_assistant", name: "Apprentice", price: 400_000 },
  { id: "bot.sage.2", kind: "bot_assistant", name: "Tactician", price: 900_000, requires: "bot.sage.1" },
  { id: "bot.sage.3", kind: "bot_assistant", name: "The Sage", price: 1_700_000, requires: "bot.sage.2" },
  { id: "bot.sage.4", kind: "bot_assistant", name: "Match Analyst", price: 2_500_000, requires: "bot.sage.3", hidden: true },
  { id: "bot.sage.5", kind: "bot_assistant", name: "Grandmaster Lab", price: 3_500_000, requires: "bot.sage.4", hidden: true },

  { id: "back.emerald-geometry", kind: "tile_back", name: "Emerald Geometry", price: 8_000, hidden: true },
  { id: "back.obsidian-hex", kind: "tile_back", name: "Obsidian Hex", price: 20_000, hidden: true },
  { id: "back.platinum-checker", kind: "tile_back", name: "Platinum Checker", price: 35_000, hidden: true },
  { id: "back.crystal-prism", kind: "tile_back", name: "Crystal Prism", price: 50_000, hidden: true },
  { id: "back.midnight-diamond", kind: "tile_back", name: "Midnight Diamond", price: 75_000, hidden: true },
  { id: "back.art-deco-brass", kind: "tile_back", name: "Art Deco Brass", price: 100_000, hidden: true },
  { id: "back.amethyst-royal", kind: "tile_back", name: "Amethyst Royal", price: 125_000, hidden: true },
  { id: "back.obsidian-circuit", kind: "tile_back", name: "Obsidian Circuit", price: 150_000, hidden: true },
  { id: "back.royal-velvet", kind: "tile_back", name: "Royal Velvet", price: 200_000, hidden: true },
  { id: "back.cosmic-constellation", kind: "tile_back", name: "Cosmic Constellation", price: 250_000, hidden: true },
  { id: "back.golden-filigree", kind: "tile_back", name: "Golden Filigree", price: 350_000, hidden: true },
  { id: "back.crimson-deco", kind: "tile_back", name: "Crimson Deco", price: 450_000, hidden: true },
  { id: "back.sapphire-frost", kind: "tile_back", name: "Sapphire Frost", price: 250_000, season: "winter", hidden: true },
  { id: "back.emerald-scales", kind: "tile_back", name: "Emerald Scales", price: 250_000, season: "spring", hidden: true },
  { id: "back.golden-sunburst", kind: "tile_back", name: "Golden Sunburst", price: 250_000, season: "summer", hidden: true },
  { id: "back.amber-oak", kind: "tile_back", name: "Amber Oak", price: 250_000, season: "autumn", hidden: true },

  { id: "mat.walnut", kind: "tile_material", name: "Walnut", price: 50_000, hidden: true },
  { id: "mat.obsidian", kind: "tile_material", name: "Obsidian", price: 150_000, hidden: true },
  { id: "mat.jade", kind: "tile_material", name: "Jade", price: 300_000, hidden: true },
  { id: "mat.marble", kind: "tile_material", name: "Marble", price: 600_000, hidden: true },
  { id: "mat.crystal", kind: "tile_material", name: "Crystal", price: 1_000_000, hidden: true },
  { id: "mat.gold", kind: "tile_material", name: "Forged Gold", price: 1_500_000, hidden: true },

  { id: "frame.brushed-steel", kind: "avatar_frame", name: "Brushed Steel", price: 15_000, hidden: true },
  { id: "frame.bronze-laurels", kind: "avatar_frame", name: "Bronze Laurels", price: 40_000, hidden: true },
  { id: "frame.silver-filigree", kind: "avatar_frame", name: "Silver Filigree", price: 75_000, hidden: true },
  { id: "frame.gold-casino", kind: "avatar_frame", name: "Casino Gold", price: 125_000, hidden: true },
  { id: "frame.emerald-circuit", kind: "avatar_frame", name: "Emerald Circuit", price: 175_000, hidden: true },
  { id: "frame.amethyst-silver", kind: "avatar_frame", name: "Amethyst Silver", price: 225_000, hidden: true },
  { id: "frame.obsidian-deco", kind: "avatar_frame", name: "Obsidian Deco", price: 275_000, hidden: true },
  { id: "frame.clockwork", kind: "avatar_frame", name: "Clockwork", price: 325_000, hidden: true },
  { id: "frame.platinum-prism", kind: "avatar_frame", name: "Platinum Prism", price: 375_000, hidden: true },
  { id: "frame.royal-velvet", kind: "avatar_frame", name: "Royal Velvet Crown", price: 450_000, hidden: true },
  { id: "frame.molten-obsidian", kind: "avatar_frame", name: "Molten Obsidian", price: 550_000, hidden: true },
  { id: "frame.astrolabe", kind: "avatar_frame", name: "Cosmic Astrolabe", price: 700_000, hidden: true },
  { id: "frame.domino-sovereign", kind: "avatar_frame", name: "Domino Sovereign", price: 1_000_000, hidden: true },
  { id: "frame.sapphire-frost", kind: "avatar_frame", name: "Sapphire Frost", price: 300_000, season: "winter", hidden: true },
  { id: "frame.botanical", kind: "avatar_frame", name: "Emerald Botanical", price: 300_000, season: "spring", hidden: true },
  { id: "frame.solar-eclipse", kind: "avatar_frame", name: "Solar Eclipse", price: 300_000, season: "summer", hidden: true },
  { id: "frame.amber-oak", kind: "avatar_frame", name: "Amber Oak", price: 300_000, season: "autumn", hidden: true },

  { id: "title.club-member", kind: "title", name: "Club Member", price: 10_000, hidden: true },
  { id: "title.night-owl", kind: "title", name: "Night Owl", price: 20_000, hidden: true },
  { id: "title.cool-head", kind: "title", name: "Cool Head", price: 30_000, hidden: true },
  { id: "title.trump-hunter", kind: "title", name: "Trump Hunter", price: 45_000, hidden: true },
  { id: "title.bluff-artist", kind: "title", name: "Bluff Artist", price: 60_000, hidden: true },
  { id: "title.tile-alchemist", kind: "title", name: "Tile Alchemist", price: 80_000, hidden: true },
  { id: "title.high-roller", kind: "title", name: "High Roller", price: 120_000, hidden: true },
  { id: "title.golden-hand", kind: "title", name: "Golden Hand", price: 160_000, hidden: true },
  { id: "title.table-legend", kind: "title", name: "Table Legend", price: 220_000, hidden: true },
  { id: "title.house-master", kind: "title", name: "House Master", price: 300_000, hidden: true },

  { id: "plate.steel", kind: "nameplate", name: "Steel", price: 50_000, hidden: true },
  { id: "plate.emerald", kind: "nameplate", name: "Emerald", price: 100_000, hidden: true },
  { id: "plate.amethyst", kind: "nameplate", name: "Amethyst", price: 200_000, hidden: true },
  { id: "plate.gold", kind: "nameplate", name: "Gold", price: 400_000, hidden: true },
  { id: "plate.aurora", kind: "nameplate", name: "Aurora", price: 800_000, hidden: true },

  { id: "emblem.classic-master", kind: "medallion", name: "Classic Master", price: 75_000, hidden: true },
  { id: "emblem.compass", kind: "medallion", name: "Emerald Compass", price: 125_000, hidden: true },
  { id: "emblem.constellation", kind: "medallion", name: "Constellation", price: 175_000, hidden: true },
  { id: "emblem.double-six", kind: "medallion", name: "Royal Double Six", price: 225_000, hidden: true },
  { id: "emblem.owl", kind: "medallion", name: "Wisdom Owl", price: 275_000, hidden: true },
  { id: "emblem.black-diamond", kind: "medallion", name: "Black Diamond", price: 350_000, hidden: true },
  { id: "emblem.molten-one", kind: "medallion", name: "Molten One-One", price: 400_000, hidden: true },
  { id: "emblem.vip-seal", kind: "medallion", name: "Sovereign Seal", price: 475_000, hidden: true },
  { id: "emblem.golden-crown", kind: "medallion", name: "Golden Crown", price: 550_000, hidden: true },
  { id: "emblem.phoenix", kind: "medallion", name: "Imperial Phoenix", price: 650_000, hidden: true },
  { id: "emblem.snowflake", kind: "medallion", name: "Winter Frost", price: 250_000, season: "winter", hidden: true },
  { id: "emblem.spring", kind: "medallion", name: "Spring Blossom", price: 250_000, season: "spring", hidden: true },
  { id: "emblem.summer", kind: "medallion", name: "Summer Sun", price: 250_000, season: "summer", hidden: true },
  { id: "emblem.amber-oak", kind: "medallion", name: "Amber Oak", price: 250_000, season: "autumn", hidden: true },

  { id: "banner.cosmic-club", kind: "banner", name: "Cosmic Club", price: 40_000, hidden: true },
  { id: "banner.art-deco", kind: "banner", name: "Obsidian Art Deco", price: 80_000, hidden: true },
  { id: "banner.highroller", kind: "banner", name: "Royal Velvet", price: 130_000, hidden: true },
  { id: "banner.aurora", kind: "banner", name: "Aurora", price: 190_000, hidden: true },
  { id: "banner.vault", kind: "banner", name: "Golden Vault", price: 300_000, hidden: true },
  { id: "banner.crystal-palace", kind: "banner", name: "Crystal Palace", price: 150_000, season: "winter", hidden: true },
  { id: "banner.sanctuary", kind: "banner", name: "Emerald Sanctuary", price: 150_000, season: "spring", hidden: true },
  { id: "banner.eclipse", kind: "banner", name: "Imperial Eclipse", price: 150_000, season: "summer", hidden: true },
  { id: "banner.amber-oak", kind: "banner", name: "Amber Oak", price: 150_000, season: "autumn", hidden: true },

  { id: "sound.wood", kind: "sound_pack", name: "Oak Table", price: 75_000, hidden: true },
  { id: "sound.marble", kind: "sound_pack", name: "Marble Hall", price: 150_000, hidden: true },
  { id: "sound.chips", kind: "sound_pack", name: "Casino Chips", price: 250_000, hidden: true },
  { id: "sound.crystal", kind: "sound_pack", name: "Crystal Chime", price: 400_000, hidden: true },

  { id: "slam.emerald-wave", kind: "slam_fx", name: "Emerald Wave", price: 150_000, hidden: true },
  { id: "slam.gold-sparks", kind: "slam_fx", name: "Golden Sparks", price: 200_000, hidden: true },
  { id: "slam.lightning", kind: "slam_fx", name: "Lightning", price: 800_000, hidden: true },
  { id: "slam.frost", kind: "slam_fx", name: "Frost Shatter", price: 400_000, hidden: true },
  { id: "slam.phoenix", kind: "slam_fx", name: "Phoenix Flame", price: 500_000, hidden: true },
  { id: "slam.nebula", kind: "slam_fx", name: "Nebula Portal", price: 700_000, hidden: true },

  { id: "victory.coin-rain", kind: "victory_fx", name: "Coin Rain", price: 300_000, hidden: true },
  { id: "victory.fireworks", kind: "victory_fx", name: "Emerald Fireworks", price: 500_000, hidden: true },

  { id: "stickers.moods", kind: "sticker_pack", name: "Moods", price: 40_000, hidden: true },
  { id: "stickers.respect", kind: "sticker_pack", name: "Respect", price: 80_000, hidden: true },
  { id: "stickers.attitude", kind: "sticker_pack", name: "Attitude", price: 120_000, hidden: true },
  { id: "stickers.big-moments", kind: "sticker_pack", name: "Big Moments", price: 200_000, hidden: true }
];

/** Kataloga prece pēc id, vai `undefined`, ja nezināma (serveris noraida pirkumu ar 400). */
export function getStoreItem(
  id: string,
  catalog: readonly StoreItem[] = STORE_CATALOG
): StoreItem | undefined {
  return catalog.find((item) => item.id === id);
}

/** Items that come with one that is owned, for nothing. */
const GRANTS: ReadonlyMap<string, readonly string[]> = new Map([
  [SUPPORT_HUMAN_ITEM_ID, ["bot.sage.1", "bot.sage.2", "bot.sage.3"]]
]);

/** What the player owns, given what they bought (`/store/owned`): ask this, not the list, whether an item is theirs. */
export function ownedWithGrants(bought: readonly string[]): readonly string[] {
  return [...new Set([...bought, ...bought.flatMap((id) => GRANTS.get(id) ?? [])])];
}

const SAGE_LEVELS = [5, 4, 3, 2, 1] as const;

/** The highest level of the Sage the player owns; 0 for none. */
export function sageLevel(bought: readonly string[]): 0 | (typeof SAGE_LEVELS)[number] {
  const owned = ownedWithGrants(bought);
  return SAGE_LEVELS.find((level) => owned.includes(`bot.sage.${level}`)) ?? 0;
}

/** How many hints the player may ask for in a round, alone or with others: one for each level up to the third. */
export function hintsPerRound(bought: readonly string[]): number {
  return Math.min(sageLevel(bought), MAX_HINTS_PER_ROUND);
}
