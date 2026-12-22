import { getStoreItem } from "@domino-poker/shared";

/** The sounds a table makes by itself, and the only ones a sound pack changes. */
export const TABLE_SOUNDS = ["deal", "tilePlaced", "trickComplete", "roundWin", "matchWin"] as const;
export type TableSound = (typeof TABLE_SOUNDS)[number];

/** The same in every pack, and heard outside a table too. */
export const COMMON_SOUNDS = ["bidClick", "uiClick", "coinClaim"] as const;
export type EffectName = TableSound | (typeof COMMON_SOUNDS)[number];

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
  coinClaim: ["/assets/sounds/Coin_claim.mp3"]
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
