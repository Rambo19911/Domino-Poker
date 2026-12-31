import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { CRYSTAL_BONUSES, getWearable, REWARDS, STORE_CATALOG, SUPPORT_HUMAN_ITEM_ID, type StoreItemKind } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { artPath, artPathsOf, backArt, backColor, cardPicture, clubScenePath, frameArt, framePath, LIVING_PICTURES, lookName, picturePath, SMALL_FRAME_PATHS, stickerPath, stickersOf, themeArt } from "../lib/store/shopArt";

const stickerPaths = (pack: string): readonly string[] => stickersOf(pack).map(stickerPath);

const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));
const SHOP_DIR = `${PUBLIC_DIR}/assets/shop`;

interface ShopFile {
  readonly file: string;
  /** 1 KB = 1024 bytes. */
  readonly maxKB: number;
  /** Width and height in pixels; sounds have none. */
  readonly size?: readonly [number, number];
  readonly alpha?: boolean;
}

const FILES: readonly ShopFile[] = [
  { file: "back/emerald-geometry.svg", maxKB: 4, size: [80, 144] },
  { file: "back/obsidian-hex.svg", maxKB: 4, size: [80, 144] },
  { file: "back/platinum-checker.svg", maxKB: 4, size: [80, 144] },
  { file: "back/crystal-prism.svg", maxKB: 4, size: [80, 144] },
  { file: "back/midnight-diamond.svg", maxKB: 4, size: [80, 144] },
  { file: "back/art-deco-brass.svg", maxKB: 4, size: [80, 144] },
  { file: "back/amethyst-royal.svg", maxKB: 4, size: [80, 144] },
  { file: "back/obsidian-circuit.svg", maxKB: 4, size: [80, 144] },
  { file: "back/royal-velvet.svg", maxKB: 4, size: [80, 144] },
  { file: "back/cosmic-constellation.svg", maxKB: 4, size: [80, 144] },
  { file: "back/golden-filigree.svg", maxKB: 4, size: [80, 144] },
  { file: "back/crimson-deco.svg", maxKB: 4, size: [80, 144] },
  { file: "back/sapphire-frost.svg", maxKB: 4, size: [80, 144] },
  { file: "back/emerald-scales.svg", maxKB: 4, size: [80, 144] },
  { file: "back/golden-sunburst.svg", maxKB: 4, size: [80, 144] },
  { file: "back/amber-oak.svg", maxKB: 4, size: [80, 144] },
  { file: "back/master-vault.svg", maxKB: 4, size: [80, 144] },
  // One stone for a whole hand, in pieces: only who meets it at a table loads it.
  { file: "back/frozen-crest.webp", maxKB: 280, size: [1454, 1027], alpha: true },
  { file: "back/frozen-crest-tile.webp", maxKB: 20, size: [205, 365], alpha: true },
  // What the crest of a team stands in, in the middle of a table, in pieces.
  { file: "emblem/crest-hologram.webp", maxKB: 200, size: [924, 1615], alpha: true },
  // The gate through which its player comes to a table, in pieces, and as it stands open.
  { file: "entrance/grand-entrance.webp", maxKB: 280, size: [1500, 975], alpha: true },
  { file: "entrance/grand-entrance-open.webp", maxKB: 40, size: [379, 438], alpha: true },
  { file: "vault/silver.svg", maxKB: 3, size: [80, 144] },
  { file: "vault/gold.svg", maxKB: 3, size: [80, 144] },
  { file: "vault/relic.svg", maxKB: 3, size: [80, 144] },
  { file: "vault/silver-classic.svg", maxKB: 3, size: [80, 160] },
  { file: "vault/silver-classic-lying.svg", maxKB: 3, size: [160, 80] },
  { file: "vault/gold-classic.svg", maxKB: 3, size: [80, 160] },
  { file: "vault/gold-classic-lying.svg", maxKB: 3, size: [160, 80] },
  { file: "vault/relic-classic.svg", maxKB: 3, size: [80, 160] },
  { file: "vault/relic-classic-lying.svg", maxKB: 3, size: [160, 80] },
  { file: "frame/brushed-steel.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/brushed-steel-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/bronze-laurels.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/bronze-laurels-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/silver-filigree.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/silver-filigree-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/gold-casino.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/gold-casino-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/emerald-circuit.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/emerald-circuit-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/amethyst-silver.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/amethyst-silver-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/obsidian-deco.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/obsidian-deco-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/clockwork.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/clockwork-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/platinum-prism.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/platinum-prism-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/royal-velvet.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/royal-velvet-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/molten-obsidian.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/molten-obsidian-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/astrolabe.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/astrolabe-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/domino-sovereign.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/domino-sovereign-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/sapphire-frost.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/sapphire-frost-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/botanical.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/botanical-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/solar-eclipse.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/solar-eclipse-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/amber-oak.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/amber-oak-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/open-house.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/open-house-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  { file: "frame/living.webp", maxKB: 60, size: [512, 512], alpha: true },
  { file: "frame/living-192.webp", maxKB: 16, size: [192, 192], alpha: true },
  // Its ring, its crystals, dark and lit, and its splinters: only who meets it, or looks at it in the store, loads them.
  { file: "frame/living-pieces.webp", maxKB: 104, size: [884, 529], alpha: true },
  { file: "title/the-host.webp", maxKB: 16, size: [256, 256], alpha: true },
  { file: "title/grand-champion.webp", maxKB: 16, size: [256, 256], alpha: true },
  { file: "title/the-solver.webp", maxKB: 16, size: [256, 256], alpha: true },
  { file: "emblem/classic-master.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/compass.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/constellation.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/double-six.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/owl.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/black-diamond.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/molten-one.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/vip-seal.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/golden-crown.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/phoenix.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/snowflake.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/spring.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/summer.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/amber-oak.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/club-patron.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "emblem/domino-league.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "banner/cosmic-club.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/art-deco.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/highroller.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/aurora.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/crystal-palace.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/vault.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/sanctuary.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/eclipse.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "banner/amber-oak.webp", maxKB: 30, size: [800, 200], alpha: false },
  { file: "nameplate/crystal-nameplate.webp", maxKB: 48, size: [616, 532], alpha: true },
  { file: "gift/espresso.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/clover.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/horseshoe.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/rose.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/bell.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/truffles.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/sundae.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/cigar.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/dice.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/whiskey.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/champagne.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/mushroom.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/watch.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/one-one.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/sapphire.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "gift/crown.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/blank-shock.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/sweating.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/sleepy.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/crying-laughing.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/bravo.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/champagne-toast.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/heart-eyes.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/respect.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/sly-bluff.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/furious-trump.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/cool-boss.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/detective.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/double-six-power.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/mind-blown.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/busted-bid.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "sticker/victory.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "trophy/cup-champion.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/vault-master.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/boss-slayer.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/club-patron.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/classic-champion.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/win-streak.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/high-roller.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/winter-crown.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/club-host.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/team-founder.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/emerald-keeper.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/sapphire-keeper.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "trophy/league-champion.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "sage/apprentice.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "sage/tactician.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "sage/the-sage.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "sage/match-analyst.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "sage/grandmaster-lab.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "boss/architect.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "boss/architect-face.webp", maxKB: 20, size: [256, 256], alpha: false },
  { file: "boss/warden.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "boss/warden-face.webp", maxKB: 20, size: [256, 256], alpha: false },
  { file: "boss/raider.webp", maxKB: 90, size: [600, 800], alpha: false },
  { file: "boss/raider-face.webp", maxKB: 20, size: [256, 256], alpha: false },
  { file: "boss/arena.webp", maxKB: 75, size: [512, 512], alpha: true },
  { file: "ticket/silver.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "ticket/obsidian.webp", maxKB: 40, size: [384, 384], alpha: true },
  { file: "patron/seal.webp", maxKB: 30, size: [256, 256], alpha: true },
  { file: "tab/tiles.webp", maxKB: 12, size: [128, 128], alpha: true },
  { file: "tab/identity.webp", maxKB: 12, size: [128, 128], alpha: true },
  { file: "tab/table.webp", maxKB: 12, size: [128, 128], alpha: true },
  { file: "tab/advisor.webp", maxKB: 12, size: [128, 128], alpha: true },
  { file: "tab/club.webp", maxKB: 12, size: [128, 128], alpha: true },
  { file: "club/winter.webp", maxKB: 130, size: [1024, 1024], alpha: false },
  { file: "club/spring.webp", maxKB: 130, size: [1024, 1024], alpha: false },
  { file: "club/summer.webp", maxKB: 130, size: [1024, 1024], alpha: false },
  { file: "club/autumn.webp", maxKB: 130, size: [1024, 1024], alpha: false },
  { file: "victory/wreath.webp", maxKB: 180, size: [840, 840], alpha: true },
  { file: "victory/leaf1.webp", maxKB: 180, size: [200, 79], alpha: true },
  { file: "victory/leaf2.webp", maxKB: 180, size: [200, 74], alpha: true },
  { file: "victory/leaf3.webp", maxKB: 180, size: [200, 79], alpha: true },
  { file: "victory/leaf4.webp", maxKB: 180, size: [200, 75], alpha: true },
  { file: "victory/coin.webp", maxKB: 180, size: [256, 256], alpha: true },
  { file: "victory/coinback.webp", maxKB: 180, size: [256, 256], alpha: true },
  { file: "slam/emerald-wave.webp", maxKB: 48, size: [328, 328], alpha: true },
  { file: "slam/gold-sparks.webp", maxKB: 48, size: [328, 328], alpha: true },
  { file: "slam/lightning.webp", maxKB: 48, size: [328, 328], alpha: true },
  { file: "slam/frost.webp", maxKB: 48, size: [328, 328], alpha: true },
  { file: "slam/phoenix.webp", maxKB: 48, size: [328, 328], alpha: true },
  { file: "slam/nebula.webp", maxKB: 48, size: [328, 328], alpha: true },
  { file: "slam/crystal.webp", maxKB: 48, size: [328, 328], alpha: true },
  // Every stone of it: only who meets it at a table, or looks at it in the store, loads it.
  { file: "slam/crystal-stones.webp", maxKB: 256, size: [1400, 1447], alpha: true },
  { file: "victory/coin-rain.webp", maxKB: 56, size: [328, 328], alpha: true },
  { file: "victory/fireworks.webp", maxKB: 56, size: [328, 328], alpha: true },
  { file: "victory/crystal.webp", maxKB: 56, size: [328, 328], alpha: true },
  // The crown and all that flies, the ice over the whole table, and the same ice broken: only who meets them at a table, or looks at them in the store, loads them.
  { file: "victory/crystal-victory.webp", maxKB: 344, size: [1500, 1544], alpha: true },
  { file: "victory/crystal-victory-ice.avif", maxKB: 384, size: [1960, 1220], alpha: true },
  { file: "victory/crystal-victory-broken.avif", maxKB: 240, size: [1372, 854], alpha: true },
  { file: "sound/chips-art.webp", maxKB: 24, size: [328, 328], alpha: true },
  { file: "sound/wood/domino_deal.mp3", maxKB: 40 },
  { file: "sound/wood/match_win.mp3", maxKB: 40 },
  { file: "sound/wood/round_win.mp3", maxKB: 40 },
  { file: "sound/wood/tile_placed-1.mp3", maxKB: 40 },
  { file: "sound/wood/tile_placed-2.mp3", maxKB: 40 },
  { file: "sound/wood/tile_placed-3.mp3", maxKB: 40 },
  { file: "sound/wood/trick_complete.mp3", maxKB: 40 },
  { file: "sound/marble/domino_deal.mp3", maxKB: 40 },
  { file: "sound/marble/match_win.mp3", maxKB: 40 },
  { file: "sound/marble/round_win.mp3", maxKB: 40 },
  { file: "sound/marble/tile_placed-1.mp3", maxKB: 40 },
  { file: "sound/marble/tile_placed-2.mp3", maxKB: 40 },
  { file: "sound/marble/tile_placed-3.mp3", maxKB: 40 },
  { file: "sound/marble/trick_complete.mp3", maxKB: 40 },
  { file: "sound/chips/domino_deal.mp3", maxKB: 40 },
  { file: "sound/chips/match_win.mp3", maxKB: 40 },
  { file: "sound/chips/round_win.mp3", maxKB: 40 },
  { file: "sound/chips/tile_placed-1.mp3", maxKB: 40 },
  { file: "sound/chips/tile_placed-2.mp3", maxKB: 40 },
  { file: "sound/chips/tile_placed-3.mp3", maxKB: 40 },
  { file: "sound/chips/trick_complete.mp3", maxKB: 40 },
  { file: "sound/crystal/domino_deal.mp3", maxKB: 40 },
  { file: "sound/crystal/match_win.mp3", maxKB: 40 },
  { file: "sound/crystal/round_win.mp3", maxKB: 40 },
  { file: "sound/crystal/tile_placed-1.mp3", maxKB: 40 },
  { file: "sound/crystal/tile_placed-2.mp3", maxKB: 40 },
  { file: "sound/crystal/tile_placed-3.mp3", maxKB: 40 },
  { file: "sound/crystal/trick_complete.mp3", maxKB: 40 },
  { file: "sound/default/domino_deal.mp3", maxKB: 40 },
  { file: "material/walnut.webp", maxKB: 50, size: [512, 512] },
  { file: "material/obsidian.webp", maxKB: 50, size: [512, 512] },
  { file: "material/jade.webp", maxKB: 50, size: [512, 512] },
  { file: "material/marble.webp", maxKB: 50, size: [512, 512] },
  { file: "material/crystal.webp", maxKB: 50, size: [512, 512] },
  { file: "material/living-crystal.webp", maxKB: 16, size: [512, 512] },
  // The light and the stone of a tile that is alive: all of it to 170 KB.
  { file: "material/living-crystal-far.webp", maxKB: 37, size: [384, 384], alpha: true },
  { file: "material/living-crystal-veil.webp", maxKB: 16, size: [320, 320], alpha: true },
  { file: "material/living-crystal-near.webp", maxKB: 64, size: [400, 400], alpha: true },
  { file: "material/living-crystal-gather.webp", maxKB: 22, size: [256, 256], alpha: true },
  { file: "material/living-crystal-glass.webp", maxKB: 26, size: [512, 512], alpha: true },
  { file: "material/living-crystal-face.webp", maxKB: 5, size: [228, 420], alpha: true }
];

interface ImageHeader {
  readonly size: readonly [number, number];
  readonly alpha?: boolean;
}

/** Reads only the header, so no image library is needed. */
function readWebpHeader(bytes: Buffer): ImageHeader {
  if (bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WEBP") {
    throw new Error("not a WebP file");
  }
  const chunk = bytes.toString("latin1", 12, 16);
  if (chunk === "VP8X") {
    return {
      size: [bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1],
      alpha: (bytes[20]! & 0x10) !== 0
    };
  }
  if (chunk === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return { size: [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1], alpha: ((bits >>> 28) & 1) === 1 };
  }
  if (chunk === "VP8 ") {
    return { size: [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], alpha: false };
  }
  throw new Error(`unknown WebP chunk "${chunk}"`);
}

/** The first `ispe` is that of the picture itself; a second picture, with its own mark, holds its transparency. */
function readAvifHeader(bytes: Buffer): ImageHeader {
  const at = bytes.indexOf("ispe", 0, "latin1");
  if (bytes.toString("latin1", 4, 12) !== "ftypavif" || at < 0) throw new Error("not an AVIF file");
  return { size: [bytes.readUInt32BE(at + 8), bytes.readUInt32BE(at + 12)], alpha: bytes.includes("auxiliary:alpha", 0, "latin1") };
}

function readSvgHeader(text: string): ImageHeader {
  const match = /<svg\b[^>]*\swidth="(\d+)"[^>]*\sheight="(\d+)"/.exec(text);
  if (!match) throw new Error("the SVG has no width and height");
  return { size: [Number(match[1]), Number(match[2])] };
}

function readHeader(file: string): ImageHeader {
  const bytes = readFileSync(`${SHOP_DIR}/${file}`);
  if (file.endsWith(".svg")) return readSvgHeader(bytes.toString("utf8"));
  return file.endsWith(".avif") ? readAvifHeader(bytes) : readWebpHeader(bytes);
}

function isPublicFile(url: string | undefined): boolean {
  return url !== undefined && existsSync(`${PUBLIC_DIR}${url}`);
}

function catalogIds(kind: StoreItemKind): string[] {
  return STORE_CATALOG.filter((item) => item.kind === kind).map((item) => item.id);
}

describe("shop files", () => {
  it("are exactly the listed ones", () => {
    const onDisk = existsSync(SHOP_DIR)
      ? readdirSync(SHOP_DIR, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll("\\", "/"))
          .map((path) => path.slice(path.indexOf("/assets/shop/") + "/assets/shop/".length))
      : [];
    expect(onDisk.sort()).toEqual(FILES.map(({ file }) => file).sort());
  });

  it("are not empty and not heavier than allowed", () => {
    const wrong = FILES.filter(({ file, maxKB }) => {
      const bytes = statSync(`${SHOP_DIR}/${file}`).size;
      return bytes === 0 || bytes > maxKB * 1024;
    });
    expect(wrong).toEqual([]);
  });

  it("have the declared size, and transparency where it is needed", () => {
    for (const { file, size, alpha } of FILES) {
      if (size === undefined) continue;
      const header = readHeader(file);
      expect(header.size, file).toEqual(size);
      if (alpha !== undefined) expect(header.alpha, file).toBe(alpha);
    }
  });
});

describe("shop art", () => {
  const KINDS_WITH_PICTURE: readonly StoreItemKind[] = [
    "tile_back", "tile_material", "avatar_frame", "medallion", "banner", "slam_fx", "victory_fx", "bot_assistant"
  ];

  it("has a file for every catalog item that is shown as a picture", () => {
    const ids = KINDS_WITH_PICTURE.flatMap(catalogIds).filter((id) => id !== "mat.gold" && id !== SUPPORT_HUMAN_ITEM_ID);
    expect(ids.filter((id) => !isPublicFile(artPath(id)))).toEqual([]);
  });

  it("has a scene for the collection of every season", () => {
    expect((["winter", "spring", "summer", "autumn"] as const).filter((season) => !isPublicFile(clubScenePath(season)))).toEqual([]);
  });

  it.each(["winter", "spring", "summer", "autumn", "crystal-cave"])("shows the look of %s with its own still pictures, and no layer over them", (season) => {
    expect(themeArt(`reward.theme.${season}`)).toEqual({
      lobby: { src: `/assets/seasons/${season}/look-cup.avif?v=1`, scrim: 0 },
      table: { src: `/assets/seasons/${season}/look-table.avif?v=1`, scrim: 0 }
    });
  });

  it("shows Crystal Cave by one small picture in its box, where a view of the game would have a frame round it, and loads that ahead for nobody", () => {
    expect([picturePath("reward.theme.crystal-cave"), artPath("reward.theme.crystal-cave")]).toEqual(["/assets/teams/bonus/B09-crystal-cave.avif", undefined]);
    expect(isPublicFile(picturePath("reward.theme.crystal-cave"))).toBe(true);
    expect(cardPicture("theme", getWearable("reward.theme.crystal-cave") ?? null)).toEqual(themeArt("reward.theme.crystal-cave").lobby);
  });

  it("has a file for every reward that is shown as a picture", () => {
    const shown = REWARDS.filter(({ kind }) => KINDS_WITH_PICTURE.includes(kind)).map(({ id }) => id);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.filter((id) => !isPublicFile(artPath(id)))).toEqual([]);
  });

  it("shows Frozen Crest by one tile of its stone where it stands by itself, and loads the stone ahead for nobody but who wears it", () => {
    const worn = "reward.back.frozen-crest";
    expect([artPath(worn), picturePath(worn), cardPicture("tile_back", getWearable(worn) ?? null)]).toEqual(["/assets/shop/back/frozen-crest.webp", "/assets/shop/back/frozen-crest-tile.webp", { src: "/assets/shop/back/frozen-crest-tile.webp" }]);
    expect(backArt(worn)).toEqual({ src: artPath(worn), color: expect.stringMatching(/^#[0-9a-f]{6}$/) });
    expect(artPathsOf("back").filter((path) => path.includes("frozen"))).toEqual([]);
    expect(isPublicFile(picturePath(worn))).toBe(true);
  });

  it("shows the Crystal Nameplate with a name on it on its card, and in its box, where there is no name, as a picture", () => {
    const worn = "reward.plate.crystal";
    expect(cardPicture("nameplate", getWearable(worn) ?? null)).toBeUndefined();
    expect(picturePath(worn)).toMatch(/crystal-nameplate\.avif$/u);
    expect(isPublicFile(picturePath(worn))).toBe(true);
  });

  it("shows Living Frame by its own picture among the frames, loads neither that nor its pieces ahead for everybody", () => {
    const worn = "reward.frame.living";
    expect([artPath(worn), picturePath(worn), cardPicture("avatar_frame", getWearable(worn) ?? null)]).toEqual(["/assets/shop/frame/living.webp", "/assets/shop/frame/living.webp", { src: "/assets/shop/frame/living.webp" }]);
    expect([framePath(worn, 164), framePath(worn, 328)]).toEqual(["/assets/shop/frame/living-192.webp", "/assets/shop/frame/living.webp"]);
    expect(SMALL_FRAME_PATHS.filter((path) => path.includes("living"))).toEqual([]);
    expect(SMALL_FRAME_PATHS).toHaveLength(18);
  });

  it("shows Grand Entrance by its gate as it stands open, and loads its pieces ahead for nobody but who wears it", () => {
    const worn = "reward.entrance.grand";
    expect([artPath(worn), picturePath(worn), cardPicture("entrance", getWearable(worn) ?? null)]).toEqual(["/assets/shop/entrance/grand-entrance.webp", "/assets/shop/entrance/grand-entrance-open.webp", { src: "/assets/shop/entrance/grand-entrance-open.webp" }]);
  });

  it("shows Crystal Eye by its picture, which is drawn on no table", () => {
    const eye = "reward.eye.crystal";
    expect([artPath(eye), picturePath(eye)]).toEqual([undefined, "/assets/teams/bonus/B10-crystal-eye.avif"]);
    expect(isPublicFile(picturePath(eye))).toBe(true);
  });

  it("shows Crystal Slam by its own picture among the slams, and its stones nowhere by themselves", () => {
    const worn = "reward.slam.crystal";
    expect([artPath(worn), picturePath(worn), cardPicture("slam_fx", getWearable(worn) ?? null)]).toEqual(["/assets/shop/slam/crystal.webp", "/assets/shop/slam/crystal.webp", { src: "/assets/shop/slam/crystal.webp" }]);
    expect(artPathsOf("slam").filter((path) => path.includes("stones"))).toEqual([]);
  });

  it("shows Crest Hologram by a picture with a crest in it, and loads its pieces ahead for nobody but who wears it", () => {
    const worn = "reward.emblem.crest-hologram";
    expect([artPath(worn), picturePath(worn), cardPicture("medallion", getWearable(worn) ?? null)]).toEqual(["/assets/shop/emblem/crest-hologram.webp", "/assets/teams/bonus/B04-crest-hologram.avif", { src: "/assets/teams/bonus/B04-crest-hologram.avif" }]);
    expect(isPublicFile(picturePath(worn))).toBe(true);
    expect(artPathsOf("emblem").filter((path) => path.includes("hologram"))).toEqual([]);
  });

  it("shows Crystal Victory by its own picture among the victories, and its ice nowhere by itself", () => {
    const worn = "reward.victory.crystal";
    expect([artPath(worn), picturePath(worn), cardPicture("victory_fx", getWearable(worn) ?? null)]).toEqual(["/assets/shop/victory/crystal.webp", "/assets/shop/victory/crystal.webp", { src: "/assets/shop/victory/crystal.webp" }]);
    expect(artPathsOf("victory").filter((path) => path.includes("crystal-victory"))).toEqual([]);
  });

  it("shows Living Crystal by its tile where it stands by itself, and loads what lives in it ahead with nothing of its kind", () => {
    const worn = "reward.mat.living-crystal";
    expect([artPath(worn), picturePath(worn)]).toEqual(["/assets/shop/material/living-crystal.webp", "/assets/teams/bonus/B07-living-crystal.avif"]);
    expect(isPublicFile(picturePath(worn))).toBe(true);
    expect(Object.values(LIVING_PICTURES).filter((path) => !isPublicFile(path))).toEqual([]);
    expect(artPathsOf("mat").filter((path) => /living-crystal-/u.test(path))).toEqual([]);
  });

  it("has no path for an item without a picture or an unknown id", () => {
    const ids = STORE_CATALOG.filter((item) => !KINDS_WITH_PICTURE.includes(item.kind)).map((item) => item.id);
    for (const id of [...ids, "mat.gold", "frame.nope", "frame", "reward.title.boss-hunter", ""]) {
      expect(artPath(id), id).toBeUndefined();
    }
  });

  it.each([
    ["back.amber-oak", "/assets/shop/back/amber-oak.svg"],
    ["frame.clockwork", "/assets/shop/frame/clockwork.webp"],
    ["mat.jade", "/assets/shop/material/jade.webp"],
    ["bot.sage.the-sage", "/assets/shop/sage/the-sage.webp"],
    ["slam.gold-sparks", "/assets/shop/slam/gold-sparks.webp"],
    ["boss.warden", "/assets/shop/boss/warden.webp"],
    ["reward.back.master-vault", "/assets/shop/back/master-vault.svg"],
    ["reward.emblem.club-patron", "/assets/shop/emblem/club-patron.webp"],
    ["reward.frame.open-house", "/assets/shop/frame/open-house.webp"],
    ["reward.title.the-host", "/assets/shop/title/the-host.webp"],
    ["reward.title.grand-champion", "/assets/shop/title/grand-champion.webp"],
    ["reward.title.the-solver", "/assets/shop/title/the-solver.webp"],
    ["reward.emblem.domino-league", "/assets/shop/emblem/domino-league.webp"],
    ["trophy.league-champion", "/assets/shop/trophy/league-champion.webp"]
  ])("shows %s with %s", (id, path) => {
    expect(artPath(id)).toBe(path);
  });

  it("has a sign in the stylesheet for every title with a picture", () => {
    const css = readFileSync("styles/avatar-badge.css", "utf8").replaceAll("\r\n", "\n");
    const titles = artPathsOf("title");
    expect(titles).toHaveLength(3);
    for (const path of titles) expect(css, path).toContain(`[data-title="${path.split("/").at(-1)!.replace(".webp", "")}"] {\n  --title-sign: url("${path}");`);
  });

  it("calls every reward as an item of its kind would be called", () => {
    const names = Object.fromEntries(CRYSTAL_BONUSES.map(({ id, kind }) => [id, lookName(kind, id)]));
    expect(names).toEqual({
      "reward.back.frozen-crest": "frozen-crest",
      "reward.plate.crystal": "crystal",
      "reward.frame.living": "living",
      "reward.emblem.crest-hologram": "crest-hologram",
      "reward.slam.crystal": "crystal",
      "reward.entrance.grand": "grand",
      "reward.mat.living-crystal": "living-crystal",
      "reward.victory.crystal": "crystal",
      "reward.theme.crystal-cave": "crystal-cave",
      "reward.eye.crystal": "crystal"
    });
    expect([lookName("tile_back", "reward.back.master-vault"), lookName("tile_material", "mat.crystal"), lookName("nameplate", "plate.gold")]).toEqual(["master-vault", "crystal", "gold"]);
  });

  it("has no name for an item of another kind, for an unknown one and for none", () => {
    expect([lookName("tile_material", "reward.plate.crystal"), lookName("nameplate", "plate.nope"), lookName("nameplate", undefined)]).toEqual([undefined, undefined, undefined]);
  });

  it("reaches every gift, trophy, ticket, boss and Sage picture by its id", () => {
    const prefixes: Readonly<Record<string, string>> = {
      gift: "gift", trophy: "trophy", ticket: "ticket", boss: "boss", sage: "bot.sage"
    };
    const unreachable = FILES.filter(({ file }) => {
      const [folder, name] = file.replace(/\.webp$/, "").split("/") as [string, string];
      const prefix = prefixes[folder];
      // The arena emblem and the round faces are not the picture of an item.
      if (prefix === undefined || file === "boss/arena.webp" || name.endsWith("-face")) return false;
      return artPath(`${prefix}.${name}`) !== `/assets/shop/${file}`;
    });
    expect(unreachable).toEqual([]);
  });

  it("gives four different stickers for every pack, and none for another id", () => {
    const paths = catalogIds("sticker_pack").map(stickerPaths);
    expect(paths.map((pack) => pack.length)).toEqual([4, 4, 4, 4]);
    expect(new Set(paths.flat()).size).toBe(16);
    expect(paths.flat().filter((path) => !isPublicFile(path))).toEqual([]);
    expect(stickerPaths("stickers.nope")).toEqual([]);
  });

  it("knows the opening and the ring colour of every frame", () => {
    for (const id of [...catalogIds("avatar_frame"), "reward.frame.open-house", "reward.frame.living"]) {
      const art = frameArt(id);
      expect(art?.hole, id).toBeGreaterThan(0.5);
      expect(art?.hole, id).toBeLessThan(0.75);
      expect(art?.ring, id).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(frameArt("frame.solar-eclipse")).toEqual({ hole: 0.523, ring: "#fbbf24" });
    // Its crystals reach further than those of any other: its opening is small.
    expect(frameArt("reward.frame.living")?.hole).toBe(0.548);
    expect(frameArt("back.amber-oak")).toBeUndefined();
  });

  it("knows the flat colour of every tile back, also of the reward", () => {
    for (const id of catalogIds("tile_back")) {
      expect(backColor(id), id).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(backColor("reward.back.master-vault")).toBe("#2ee6b6");
    expect(backColor("frame.amber-oak")).toBeUndefined();
  });
});
