/** Where the pictures of the shop items are, and what the game must know to draw them. */

import type { ShopTabId } from "./shopTabs";

const ROOT = "/assets/shop";

/** The still coin beside a price. */
export const COIN_PICTURE = `${ROOT}/victory/coin.webp`;

export interface FrameArt {
  /** Diameter of the opening, as a part of the picture's width. */
  readonly hole: number;
  /** Colour of the plain ring that stands in for the picture where it would be too small. */
  readonly ring: string;
}

const FRAMES: ReadonlyMap<string, FrameArt> = new Map([
  ["frame.brushed-steel", { hole: 0.711, ring: "#94a3b8" }],
  ["frame.bronze-laurels", { hole: 0.688, ring: "#b88346" }],
  ["frame.silver-filigree", { hole: 0.668, ring: "#dbe3ec" }],
  ["frame.gold-casino", { hole: 0.707, ring: "#e5b949" }],
  ["frame.emerald-circuit", { hole: 0.621, ring: "#2ee6b6" }],
  ["frame.amethyst-silver", { hole: 0.598, ring: "#a855f7" }],
  ["frame.obsidian-deco", { hole: 0.617, ring: "#c79a3a" }],
  ["frame.clockwork", { hole: 0.598, ring: "#9a6b2f" }],
  ["frame.platinum-prism", { hole: 0.691, ring: "#c9e4dc" }],
  ["frame.royal-velvet", { hole: 0.605, ring: "#b01c45" }],
  ["frame.molten-obsidian", { hole: 0.691, ring: "#f97316" }],
  ["frame.astrolabe", { hole: 0.625, ring: "#38bdf8" }],
  ["frame.domino-sovereign", { hole: 0.625, ring: "#f0c85a" }],
  ["frame.sapphire-frost", { hole: 0.664, ring: "#60a5fa" }],
  ["frame.botanical", { hole: 0.691, ring: "#34d399" }],
  ["frame.solar-eclipse", { hole: 0.523, ring: "#fbbf24" }],
  ["frame.amber-oak", { hole: 0.609, ring: "#d97706" }]
]);

/** One flat colour for each tile back, for tiles too small to show the pattern. */
const BACK_COLORS: ReadonlyMap<string, string> = new Map([
  ["back.emerald-geometry", "#14735a"],
  ["back.obsidian-hex", "#3a3f4a"],
  ["back.platinum-checker", "#5b6b82"],
  ["back.crystal-prism", "#2f7fb0"],
  ["back.midnight-diamond", "#1d3a6b"],
  ["back.art-deco-brass", "#8a6a2c"],
  ["back.amethyst-royal", "#6d35a3"],
  ["back.obsidian-circuit", "#0f8f78"],
  ["back.royal-velvet", "#8a1c36"],
  ["back.cosmic-constellation", "#17505f"],
  ["back.golden-filigree", "#b98a2e"],
  ["back.crimson-deco", "#b3261e"],
  ["back.sapphire-frost", "#3f8fd6"],
  ["back.emerald-scales", "#1f9c5b"],
  ["back.golden-sunburst", "#d9992b"],
  ["back.amber-oak", "#a85a1c"],
  ["back.master-vault", "#2ee6b6"]
]);

const STICKER_PACKS: ReadonlyMap<string, readonly string[]> = new Map([
  ["stickers.moods", ["blank-shock", "sweating", "sleepy", "crying-laughing"]],
  ["stickers.respect", ["bravo", "champagne-toast", "heart-eyes", "respect"]],
  ["stickers.attitude", ["sly-bluff", "furious-trump", "cool-boss", "detective"]],
  ["stickers.big-moments", ["double-six-power", "mind-blown", "busted-bid", "victory"]]
]);

/** Items with one WebP picture. Only names listed here have a file: Forged Gold is drawn with CSS. */
const PICTURES: readonly { idPrefix: string; folder: string; names: readonly string[] }[] = [
  { idPrefix: "emblem", folder: "emblem", names: [
    "classic-master", "compass", "constellation", "double-six", "owl", "black-diamond", "molten-one",
    "vip-seal", "golden-crown", "phoenix", "snowflake", "spring", "summer", "amber-oak", "club-patron"
  ] },
  { idPrefix: "banner", folder: "banner", names: [
    "cosmic-club", "art-deco", "highroller", "aurora", "crystal-palace", "vault", "sanctuary", "eclipse",
    "amber-oak"
  ] },
  { idPrefix: "mat", folder: "material", names: ["walnut", "obsidian", "jade", "marble", "crystal"] },
  { idPrefix: "gift", folder: "gift", names: [
    "espresso", "clover", "horseshoe", "rose", "bell", "truffles", "sundae", "cigar", "dice", "whiskey",
    "champagne", "mushroom", "watch", "one-one", "sapphire", "crown"
  ] },
  { idPrefix: "trophy", folder: "trophy", names: [
    "cup-champion", "vault-master", "boss-slayer", "club-patron", "classic-champion", "win-streak",
    "high-roller", "winter-crown"
  ] },
  { idPrefix: "boss", folder: "boss", names: ["architect", "warden", "raider"] },
  { idPrefix: "ticket", folder: "ticket", names: ["silver", "obsidian"] },
  { idPrefix: "bot.sage", folder: "sage", names: ["1", "2", "3", "4", "5"] }
];

const ART_PATHS: ReadonlyMap<string, string> = new Map([
  ...[...BACK_COLORS.keys()].map((id) => [id, `${ROOT}/${id.replace(".", "/")}.svg`] as const),
  ...[...FRAMES.keys()].map((id) => [id, `${ROOT}/${id.replace(".", "/")}.webp`] as const),
  ...PICTURES.flatMap(({ idPrefix, folder, names }) =>
    names.map((name) => [`${idPrefix}.${name}`, `${ROOT}/${folder}/${name}.webp`] as const)
  )
]);

/** A reward uses the same picture as an item of its kind: `reward.back.x` is drawn as `back.x`. */
function withoutReward(id: string): string {
  return id.replace(/^reward\./, "");
}

/** The picture of an item, or `undefined` for one that has none. Sticker packs: `stickerPaths`. */
export function artPath(id: string): string | undefined {
  return ART_PATHS.get(withoutReward(id));
}

/** The four stickers of a pack; empty for an id that is not a pack. */
export function stickerPaths(id: string): readonly string[] {
  return (STICKER_PACKS.get(id) ?? []).map((name) => `${ROOT}/sticker/${name}.webp`);
}

export function frameArt(id: string): FrameArt | undefined {
  return FRAMES.get(withoutReward(id));
}

export function backColor(id: string): string | undefined {
  return BACK_COLORS.get(withoutReward(id));
}

export function tabArtPath(tab: ShopTabId): string {
  return `${ROOT}/tab/${tab}.webp`;
}
