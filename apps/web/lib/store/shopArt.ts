/** Where the pictures of the shop items are, and what the game must know to draw them. */

import { getWearable, STICKER_PACKS, type GiftId, type ReactionId, type SeasonId, type StoreItem, type StoreItemKind } from "@domino-poker/shared";
import type { CSSProperties } from "react";

import { LOGO_SRC } from "../site";
import { DEFAULT_THEME, isSoldTheme, themeOfItem, type ThemeId } from "../theme";
import type { ShopTabId } from "./shopTabs";

const ROOT = "/assets/shop";

/** The still coin beside a price, and the front of one that falls. */
export const COIN_PICTURE = `${ROOT}/victory/coin.webp`;
/** Beside the name of who gave to the cup that is on. */
export const PATRON_SEAL = `${ROOT}/patron/seal.webp`;
export const COIN_BACK_PICTURE = `${ROOT}/victory/coinback.webp`;
/** What a cup's final ends with. It is no item, and nobody can wear it. */
export const LAUREL_PICTURE = `${ROOT}/victory/wreath.webp`;
export const LAUREL_LEAF_PICTURES = [1, 2, 3, 4].map((nth) => `${ROOT}/victory/leaf${nth}.webp`);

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
  ["frame.amber-oak", { hole: 0.609, ring: "#d97706" }],
  ["frame.open-house", { hole: 0.586, ring: "#e0a93f" }],
  ["frame.living", { hole: 0.548, ring: "#c084fc" }]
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

/** What the crystal of a team opens for the backs of the tiles: one stone for the whole hand, so its picture is a sheet of pieces (`lib/crystal/frozenCrest.ts`). */
const FROZEN_CREST = "reward.back.frozen-crest";
export const FROZEN_CREST_SHEET = `${ROOT}/back/frozen-crest.webp`;
const FROZEN_CREST_COLOR = "#7a35d8";
export const isFrozenCrest = (id: string | undefined): boolean => id === FROZEN_CREST;

/** What the crystal of a team opens for the names: a plate as long as the name on it, so its picture is a sheet of pieces as well (`lib/crystal/crystalPlate.ts`). */
const CRYSTAL_PLATE = "reward.plate.crystal";
export const CRYSTAL_PLATE_SHEET = `${ROOT}/nameplate/crystal-nameplate.webp`;

/** What the crystal of a team opens for the avatars: a frame that lives. It has a picture as every frame, and these are the pieces it is alive with (`lib/crystal/livingFrame.ts`): only who meets one loads either. */
const LIVING_FRAME = "reward.frame.living" as const;
export const LIVING_FRAME_PIECES = `${ROOT}/frame/living-pieces.webp`;
export const isLivingFrame = (id: string | undefined): id is typeof LIVING_FRAME => id === LIVING_FRAME;

/** What the crystal of a team opens for the middle of a table: a crest that stands in light, over a foot out of the pieces of one sheet (`lib/crystal/crestHologram.ts`). */
const CREST_HOLOGRAM = "reward.emblem.crest-hologram";
export const CREST_HOLOGRAM_SHEET = `${ROOT}/emblem/crest-hologram.webp`;
export const isCrestHologram = (id: string | undefined): boolean => id === CREST_HOLOGRAM;

/** What the crystal of a team opens for the way to a table: a gate, built of the pieces of one sheet (`lib/entrance/gatePieces.ts`). */
const GRAND_ENTRANCE = "reward.entrance.grand";
export const GRAND_ENTRANCE_SHEET = `${ROOT}/entrance/grand-entrance.webp`;

/** What the crystal of a team opens for the tiles that are slammed: every stone of it on one sheet (`lib/crystal/slamStones.ts`). Its item has a still picture of its own, as the slams of the store. */
export const CRYSTAL_STONES_SHEET = `${ROOT}/slam/crystal-stones.webp`;

/** What the crystal of a team opens for who wins a match: its pieces on one sheet (`lib/crystal/victoryPieces.ts`), the ice over the table, and the same ice as it breaks. */
export const CRYSTAL_VICTORY_SHEET = `${ROOT}/victory/crystal-victory.webp`;
export const CRYSTAL_ICE_PICTURES = [`${ROOT}/victory/crystal-victory-ice.avif`, `${ROOT}/victory/crystal-victory-broken.avif`] as const;

/** What the crystal of a team opens for the faces of the tiles: black stone with light in it. A tile lies still with one picture, as of every material; these are for one that is alive (`lib/crystal/livingCrystal.ts`), and only who meets one loads them. */
const LIVING_CRYSTAL = "reward.mat.living-crystal";
const livingPicture = (part: string): string => `${ROOT}/material/living-crystal-${part}.webp`;
export const LIVING_PICTURES = {
  /** Its three clouds, the one between the two lights dark. */
  far: livingPicture("far"),
  veil: livingPicture("veil"),
  near: livingPicture("near"),
  /** The light as it runs together. */
  gather: livingPicture("gather"),
  /** What stands still over them: the clefts of the stone, and its polished cut. */
  glass: livingPicture("glass"),
  face: livingPicture("face")
} as const;
export const isLivingCrystal = (id: string | undefined): boolean => id === LIVING_CRYSTAL;

/** What a sound pack is made to sound like: tiles of a material (its item in the store), or chips. */
const SOUND_ARTS: ReadonlyMap<string, SoundArt> = new Map([
  ["sound.wood", { material: "mat.walnut" }],
  ["sound.marble", { material: "mat.marble" }],
  ["sound.chips", { picture: `${ROOT}/sound/chips-art.webp` }],
  ["sound.crystal", { material: "mat.crystal" }]
]);

export interface SoundArt {
  /** Missing: the standard tile. */
  readonly material?: string;
  /** Shown in place of a tile. */
  readonly picture?: string;
}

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
  { idPrefix: "mat", folder: "material", names: ["walnut", "obsidian", "jade", "marble", "crystal", "living-crystal"] },
  { idPrefix: "gift", folder: "gift", names: [
    "espresso", "clover", "horseshoe", "rose", "bell", "truffles", "sundae", "cigar", "dice", "whiskey",
    "champagne", "mushroom", "watch", "one-one", "sapphire", "crown"
  ] },
  { idPrefix: "slam", folder: "slam", names: ["emerald-wave", "gold-sparks", "lightning", "frost", "phoenix", "nebula", "crystal"] },
  { idPrefix: "victory", folder: "victory", names: ["coin-rain", "fireworks", "crystal"] },
  { idPrefix: "trophy", folder: "trophy", names: [
    "cup-champion", "vault-master", "boss-slayer", "club-patron", "classic-champion", "win-streak",
    "high-roller", "winter-crown", "club-host", "team-founder", "emerald-keeper", "sapphire-keeper"
  ] },
  { idPrefix: "title", folder: "title", names: ["the-host"] },
  { idPrefix: "boss", folder: "boss", names: ["architect", "warden", "raider"] },
  { idPrefix: "ticket", folder: "ticket", names: ["silver", "obsidian"] },
  { idPrefix: "bot.sage", folder: "sage", names: ["apprentice", "tactician", "the-sage", "match-analyst", "grandmaster-lab"] }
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

/**
 * What an item is called by the stylesheet (`data-plate`, `data-mat`, `data-title`): `plate.gold` is `gold`, and a
 * reward is called as an item of its kind. `undefined` for none, for an item of another kind and for one this version
 * does not know. The game may not draw it yet: whoever wears it on the page asks `stillOf` first.
 */
export function lookName(kind: StoreItemKind, id: string | undefined): string | undefined {
  if (id === undefined || getWearable(id)?.kind !== kind) return undefined;
  const name = withoutReward(id);
  return name.slice(name.indexOf(".") + 1);
}

/** What is drawn out of a sheet of pieces. */
const SHEETS: ReadonlyMap<string, string> = new Map([
  [FROZEN_CREST, FROZEN_CREST_SHEET],
  [CREST_HOLOGRAM, CREST_HOLOGRAM_SHEET],
  [GRAND_ENTRANCE, GRAND_ENTRANCE_SHEET]
]);

/** The picture of an item, or `undefined` for one that has none. Sticker packs: `stickersOf`. */
export function artPath(id: string): string | undefined {
  return SHEETS.get(id) ?? ART_PATHS.get(withoutReward(id));
}

const BONUSES = "/assets/teams/bonus";

/**
 * What the crystal of a team opens and the game does not draw yet: a still picture stands for it where it is shown by
 * itself. It draws all of them by now.
 */
const STILLS: ReadonlyMap<string, string> = new Map();

/** The still picture of an item that the game does not draw; `undefined` for all others. It is no `artPath`: that one is worn, lies on tables and is loaded ahead. */
export function stillOf(id: string): string | undefined {
  return STILLS.get(id);
}

/** The game draws the item itself, as it draws every standard look (null). */
export const isDrawn = (item: StoreItem | null): boolean => item === null || stillOf(item.id) === undefined;

/**
 * Those that are not shown by themselves as they are on their card. Four are drawn out of a sheet: one tile of the stone, a
 * plate for its box, where nobody's name is on it, the hologram with a crest in it, and the gate as it stands open. Of Living
 * Crystal it is a tile, and not the stone all are cut from. Crystal Cave is shown by views of the game, which would lie in the
 * box with a frame round them. The Eye is nothing that is worn.
 */
const ALONE: ReadonlyMap<string, string> = new Map([
  [FROZEN_CREST, `${ROOT}/back/frozen-crest-tile.webp`],
  [CRYSTAL_PLATE, `${BONUSES}/B02-crystal-nameplate.avif`],
  [CREST_HOLOGRAM, `${BONUSES}/B04-crest-hologram.avif`],
  [GRAND_ENTRANCE, `${ROOT}/entrance/grand-entrance-open.webp`],
  [LIVING_CRYSTAL, `${BONUSES}/B07-living-crystal.avif`],
  ["reward.theme.crystal-cave", `${BONUSES}/B09-crystal-cave.avif`],
  ["reward.eye.crystal", `${BONUSES}/B10-crystal-eye.avif`]
]);

/** What an item is shown by where it stands by itself: in the store, and in its box. */
export function picturePath(id: string): string | undefined {
  return ALONE.get(id) ?? stillOf(id) ?? artPath(id);
}

/** A title with a sign of its own, as the stylesheet knows its look (`data-title`); `undefined` for one that is plain words. */
export function titleLook(id: string | undefined): string | undefined {
  return id === undefined || artPath(id) === undefined ? undefined : lookName("title", id);
}

/** A level of The Sage, moving; its still picture is `artPath`. */
export const sageLoopPath = (id: string): string => `/assets/live/sage/${id.slice("bot.sage.".length)}.avif`;

/** The pictures of every item whose id begins so: `boss` for `boss.*`. */
export function artPathsOf(idPrefix: string): readonly string[] {
  return [...ART_PATHS].flatMap(([id, path]) => (id.startsWith(`${idPrefix}.`) ? [path] : []));
}

export interface Picture {
  readonly src: string;
  /** How dark the layer over it is, from 0 to 1 (`--scrim`). */
  readonly scrim?: number;
}

/** For the stylesheet to draw the layer. Always said for a theme: the page around it has a `--scrim` of its own. */
export function scrimStyle(picture: Picture | undefined): CSSProperties {
  return { "--scrim": picture?.scrim } as CSSProperties;
}

/** How dark the game draws each theme: the `--scrim` of its screens in its stylesheet. */
const THEME_SCRIMS: Readonly<Record<ThemeId, { readonly lobby: number; readonly table: number }>> = {
  default: { lobby: 0, table: 0 },
  twilight: { lobby: 0.58, table: 0.55 },
  rain: { lobby: 0.4, table: 0.48 },
  "pop-out": { lobby: 0.55, table: 0.48 },
  confetti: { lobby: 0.48, table: 0.45 },
  bubbles: { lobby: 0.42, table: 0.42 },
  luminous: { lobby: 0.25, table: 0.3 },
  winter: { lobby: 0, table: 0 },
  spring: { lobby: 0, table: 0 },
  summer: { lobby: 0, table: 0 },
  autumn: { lobby: 0, table: 0 },
  "crystal-cave": { lobby: 0, table: 0 }
};

/** The two pictures a theme is shown by. Of a season and of Crystal Cave they are views of the game in its look, the cup's window and a table (tests/e2e/season-shots.spec.ts takes them): its bare scenes are dark and empty. */
function stillPictures(theme: ThemeId): { readonly lobby: string; readonly table: string } {
  if (theme === DEFAULT_THEME) return { lobby: "/assets/backgrounds/lobby.svg?v=2", table: "/assets/backgrounds/mp-room.svg?v=2" };
  if (isSoldTheme(theme)) return { lobby: `/assets/backgrounds/themes/${theme}/poster/lobby.jpg?v=1`, table: `/assets/backgrounds/themes/${theme}/poster/mp-room.jpg?v=1` };
  return { lobby: `/assets/seasons/${theme}/look-cup.avif?v=1`, table: `/assets/seasons/${theme}/look-table.avif?v=1` };
}

/** How a theme is shown. Of one that is sold, and of the standard look (without an item), the lobby and the table with other players: the same files, and as dark, as in its stylesheet. */
export function themeArt(id: string | undefined): { readonly lobby: Picture; readonly table: Picture } {
  const theme = themeOfItem(id);
  const { lobby, table } = stillPictures(theme);
  const scrims = THEME_SCRIMS[theme];
  return { lobby: { src: lobby, scrim: scrims.lobby }, table: { src: table, scrim: scrims.table } };
}

/** The picture on an item's card, or on the card of the standard look; `undefined` where there is none, or the game draws the item itself. */
export function cardPicture(kind: StoreItemKind, item: StoreItem | null): Picture | undefined {
  if (kind === "theme" && isDrawn(item)) return themeArt(item?.id).lobby;
  if (kind === "medallion" && item === null) return { src: LOGO_SRC };
  // The player's own name stands on it.
  if (kind === "nameplate") return undefined;
  const src = item === null ? undefined : picturePath(item.id);
  return src === undefined ? undefined : { src };
}

/** What stands for a sound pack, which has no picture of its own; the standard tile for the standard sounds. */
export function soundArt(id: string | undefined): SoundArt {
  return SOUND_ARTS.get(id ?? "") ?? {};
}

/** The stickers of a pack; empty for an id that is not a pack. */
export function stickersOf(id: string): readonly ReactionId[] {
  return (STICKER_PACKS as Readonly<Record<string, readonly ReactionId[]>>)[id] ?? [];
}

/** The picture of a sticker. */
export function stickerPath(id: ReactionId): string {
  return `${ROOT}/sticker/${id.replace(/^sticker\./, "")}.webp`;
}

/** The picture of a gift. */
export function giftPath(id: GiftId): string {
  return `${ROOT}/${id.replace(".", "/")}.webp`;
}

export function frameArt(id: string): FrameArt | undefined {
  return FRAMES.get(withoutReward(id));
}

/** A frame's picture for a width in pixels: every frame has a small file beside the large one. */
export function framePath(id: string, width: number): string | undefined {
  const large = frameArt(id) === undefined ? undefined : artPath(id);
  return width >= 200 ? large : large?.replace(/\.webp$/, "-192.webp");
}

/** Every frame that others may be met in at any time, as a table's avatar on a computer or a phone wears it. */
export const SMALL_FRAME_PATHS: readonly string[] = [...FRAMES.keys()].filter((id) => id !== withoutReward(LIVING_FRAME)).flatMap((id) => framePath(id, 0) ?? []);

export function backColor(id: string): string | undefined {
  return isFrozenCrest(id) ? FROZEN_CREST_COLOR : BACK_COLORS.get(withoutReward(id));
}

export interface BackArt {
  readonly src: string;
  /** Stands in for the picture where it would be too small, and until it has loaded. */
  readonly color: string;
}

/** The tile back a player wears; `undefined` for none, for an item that is no back and for one this version does not know. */
export function backArt(id: string | undefined): BackArt | undefined {
  const [src, color] = id === undefined ? [] : [artPath(id), backColor(id)];
  return src === undefined || color === undefined ? undefined : { src, color };
}

/** A boss's face alone, for the circle of an avatar. */
export function bossFacePath(id: "boss.architect" | "boss.warden" | "boss.raider"): string {
  return `${ROOT}/${id.replace(".", "/")}-face.webp`;
}

/** The place a season's collection is shown in. */
export function clubScenePath(season: SeasonId): string {
  return `${ROOT}/club/${season}.webp`;
}

export function tabArtPath(tab: ShopTabId): string {
  return `${ROOT}/tab/${tab}.webp`;
}
