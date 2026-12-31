import { getStoreItem } from "@domino-poker/shared";

/** The sounds a table makes by itself, and the only ones a sound pack changes. */
export const TABLE_SOUNDS = ["deal", "tilePlaced", "trickComplete", "roundWin", "matchWin"] as const;
export type TableSound = (typeof TABLE_SOUNDS)[number];

/** The same in every pack, and heard outside a table too. */
export const COMMON_SOUNDS = ["bidClick", "uiClick", "coinClaim"] as const;

/** The same in every pack too, but heard in one place only, and loaded when it opens. */
export const PLACE_SOUNDS = {
  pyramid: ["pyramidPick", "pyramidAlone", "pyramidUndo", "pyramidStuck"],
  daily: ["wheelTick", "wheelPrize", "wheelRing", "fruitPick", "treeGrow"],
  fives: ["fivesScore1", "fivesScore2", "fivesScore3"],
  parcel: ["parcelCharge", "parcelSmall", "parcelClub", "parcelCasket", "parcelEgg"],
  team: ["teamFounded"]
} as const;
export type SoundPlace = keyof typeof PLACE_SOUNDS;

/** The crystal of a team grows to a level. Each is loaded alone, as that level comes near. Whose it is: `soundOf` in `lib/teams/newLevel.ts`. */
export type CrystalSound = `crystal${1 | 5 | 10 | 11 | 12 | 15 | 20 | 21 | 22}`;

/** A level of the league: the medal turns over, its metal changes, and the first time on the highest of them. Each is loaded alone, with its film. */
export type LeagueSound = "leagueUp" | "leagueMetal" | "leagueTop";

/** What is heard of a bonus of a team's crystal, by its item. Loaded with a table at which somebody wears it, and nowhere else ahead. The other bonuses are there all the time, and silent. */
export const BONUS_SOUNDS = {
  "reward.back.frozen-crest": ["frozenCrest"],
  "reward.emblem.crest-hologram": ["crestHologram"],
  "reward.slam.crystal": ["slamBreath", "slamStrike"],
  "reward.entrance.grand": ["grandEntrance"],
  "reward.mat.living-crystal": ["livingCrystal"],
  "reward.victory.crystal": ["crystalVictoryFrost", "crystalVictory"],
  "reward.eye.crystal": ["crystalEye"]
} as const;
export type BonusSound = (typeof BONUS_SOUNDS)[keyof typeof BONUS_SOUNDS][number];

export type EffectName = TableSound | (typeof COMMON_SOUNDS)[number] | (typeof PLACE_SOUNDS)[SoundPlace][number] | CrystalSound | LeagueSound | BonusSound;

/** Each sound's files; one with several plays them by turns. */
export type EffectFiles = Readonly<Record<EffectName, readonly string[]>>;

const STANDARD: EffectFiles = {
  deal: ["/assets/shop/sound/default/domino_deal.mp3"],
  tilePlaced: ["/assets/sounds/tile_placed.mp3"],
  trickComplete: ["/assets/sounds/trick_complete.mp3"],
  roundWin: ["/assets/sounds/round_win.mp3"],
  matchWin: ["/assets/sounds/round_win.mp3"],
  bidClick: ["/assets/sounds/bid_click.mp3"],
  uiClick: ["/assets/sounds/mixkit-typewriter-soft-click.wav"],
  coinClaim: ["/assets/sounds/Coin_claim.mp3"],
  pyramidPick: ["/assets/sounds/pyramid_pick.mp3"],
  pyramidAlone: ["/assets/sounds/pyramid_alone.mp3"],
  pyramidUndo: ["/assets/sounds/pyramid_undo.mp3"],
  pyramidStuck: ["/assets/sounds/pyramid_stuck.mp3"],
  wheelTick: ["/assets/sounds/wheel_tick.mp3"],
  wheelPrize: ["/assets/sounds/wheel_prize.mp3"],
  wheelRing: ["/assets/sounds/wheel_ring.mp3"],
  fruitPick: ["/assets/sounds/fruit_pick.mp3"],
  treeGrow: ["/assets/sounds/tree_grow.mp3"],
  fivesScore1: ["/assets/sounds/fives_score_1.mp3"],
  fivesScore2: ["/assets/sounds/fives_score_2.mp3"],
  fivesScore3: ["/assets/sounds/fives_score_3.mp3"],
  parcelCharge: ["/assets/sounds/parcel_charge.mp3"],
  parcelSmall: ["/assets/sounds/parcel_small.mp3"],
  parcelClub: ["/assets/sounds/parcel_club.mp3"],
  parcelCasket: ["/assets/sounds/parcel_casket.mp3"],
  parcelEgg: ["/assets/sounds/parcel_egg.mp3"],
  teamFounded: ["/assets/sounds/team_founded.mp3"],
  crystal1: ["/assets/sounds/crystal_level_1.mp3"],
  crystal5: ["/assets/sounds/crystal_level_5.mp3"],
  crystal10: ["/assets/sounds/crystal_level_10.mp3"],
  crystal11: ["/assets/sounds/crystal_level_11.mp3"],
  crystal12: ["/assets/sounds/crystal_level_12.mp3"],
  crystal15: ["/assets/sounds/crystal_level_15.mp3"],
  crystal20: ["/assets/sounds/crystal_level_20.mp3"],
  crystal21: ["/assets/sounds/crystal_level_21.mp3"],
  crystal22: ["/assets/sounds/crystal_level_22.mp3"],
  leagueUp: ["/assets/sounds/league_up.mp3"],
  leagueMetal: ["/assets/sounds/league_metal.mp3"],
  leagueTop: ["/assets/sounds/league_top.mp3"],
  frozenCrest: ["/assets/sounds/bonus/frozen-crest.mp3"],
  crestHologram: ["/assets/sounds/bonus/crest-hologram.mp3"],
  slamBreath: ["/assets/sounds/bonus/slam-breath.mp3"],
  slamStrike: ["/assets/sounds/bonus/slam-strike.mp3"],
  grandEntrance: ["/assets/sounds/bonus/grand-entrance.mp3"],
  livingCrystal: ["/assets/sounds/bonus/living-crystal.mp3"],
  crystalVictoryFrost: ["/assets/sounds/bonus/crystal-victory-frost.mp3"],
  crystalVictory: ["/assets/sounds/bonus/crystal-victory.mp3"],
  crystalEye: ["/assets/sounds/bonus/crystal-eye.mp3"]
};

/** The standard file of a win is 12 dB louder than those of the packs. It is played as loud as theirs, or it would outdo the victory of a team's crystal too. Every other file is as loud as it should be. */
const LOUDNESS: Readonly<Record<string, number>> = { "/assets/sounds/round_win.mp3": 0.26 };
export const loudnessOf = (path: string): number => LOUDNESS[path] ?? 1;

/** The gates of several players open one after another, the viewer's own last: that one must not be the softest (`playGate`). The glass of a tile is quiet as it is: the fourth in a trick would not be heard any more. */
const NEVER_CROWD: ReadonlySet<EffectName> = new Set(["grandEntrance", "livingCrystal"]);
const CROWDING: ReadonlySet<EffectName> = new Set(Object.values(BONUS_SOUNDS).flat().filter((name) => !NEVER_CROWD.has(name)));
/** Heard more softly the sooner it follows itself at a table: several players of one team must not become noise. */
export const isCrowding = (name: EffectName): boolean => CROWDING.has(name);

/** The files of a sound pack, by its item in the store; the standard ones for none, or one this version does not know. */
export function effectFiles(pack: string | undefined): EffectFiles {
  if (pack === undefined || getStoreItem(pack)?.kind !== "sound_pack") return STANDARD;
  const file = (name: string) => `/assets/shop/sound/${pack.slice("sound.".length)}/${name}.mp3`;
  return {
    ...STANDARD,
    deal: [file("domino_deal")],
    tilePlaced: [file("tile_placed-1"), file("tile_placed-2"), file("tile_placed-3")],
    trickComplete: [file("trick_complete")],
    roundWin: [file("round_win")],
    matchWin: [file("match_win")]
  };
}
