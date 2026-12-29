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

export type EffectName = TableSound | (typeof COMMON_SOUNDS)[number] | (typeof PLACE_SOUNDS)[SoundPlace][number];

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
  teamFounded: ["/assets/sounds/team_founded.mp3"]
};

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
