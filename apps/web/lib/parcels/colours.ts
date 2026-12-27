import type { ParcelKind } from "./parcelKind";

/** 0 to 255 each. */
export type Rgb = readonly [red: number, green: number, blue: number];

/** The two colours of a look that a parcel wears: `--primary` and `--wheel-arc-top`. */
export interface Look {
  readonly bright: Rgb;
  readonly deep: Rgb;
}

/** Of what is dark, of middle grey, and of what is light on the relief. */
type Ramp = readonly [dark: Rgb, middle: Rgb, light: Rgb];

export interface Dress {
  readonly cover: Rgb;
  readonly ribbon: Rgb;
  readonly metal: Ramp;
  readonly stone: Ramp;
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** The metal is gold in every look. */
const GOLD: Ramp = [[38, 17, 3], [214, 150, 48], [255, 240, 196]];

const mix = (from: Rgb, to: Rgb, share: number): Rgb => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, from[2] + (to[2] - from[2]) * share];
const stoneOf = (color: Rgb): Ramp => [mix(color, BLACK, 0.72), color, mix(color, WHITE, 0.92)];

/** What a wrapping wears in a look: a greater one has the deeper, fuller colour. */
export function dressOf(kind: ParcelKind, { bright, deep }: Look): Dress {
  switch (kind) {
    case "small":
      return { cover: mix(bright, WHITE, 0.62), ribbon: mix(bright, deep, 0.45), metal: GOLD, stone: stoneOf(bright) };
    case "club":
      return { cover: mix(deep, bright, 0.1), ribbon: bright, metal: GOLD, stone: stoneOf(bright) };
    case "casket":
      return { cover: mix(deep, bright, 0.5), ribbon: bright, metal: GOLD, stone: stoneOf(mix(bright, WHITE, 0.1)) };
    case "egg":
      return { cover: mix(deep, bright, 0.74), ribbon: bright, metal: GOLD, stone: stoneOf(mix(bright, WHITE, 0.3)) };
  }
}

/** What each of the 256 greys becomes, red, green and blue one after another. */
const table = (colorOf: (grey: number, channel: 0 | 1 | 2) => number): Uint8ClampedArray =>
  Uint8ClampedArray.from({ length: 768 }, (_, nth) => colorOf(Math.floor(nth / 3) / 255, (nth % 3) as 0 | 1 | 2));

/** Paper and silk: the light lies hard on the colour, and the middle grey is the colour itself. */
const laid = (color: Rgb): Uint8ClampedArray =>
  table((grey, channel) => {
    const own = color[channel] / 255;
    return 255 * (grey < 0.5 ? 2 * grey * own : 1 - 2 * (1 - grey) * (1 - own));
  });

const ramp = ([dark, middle, light]: Ramp): Uint8ClampedArray =>
  table((grey, channel) => (grey < 0.5 ? dark[channel] + (middle[channel] - dark[channel]) * grey * 2 : middle[channel] + (light[channel] - middle[channel]) * (grey * 2 - 1)));

/**
 * Lays the colours over a part's grey relief, in place. `zones` says for each pixel whose colour it takes:
 * red the cover's, green the ribbon's, blue the metal's, and what is left of 255 the stones'.
 */
export function dye(relief: Uint8ClampedArray, zones: Uint8ClampedArray, { cover, ribbon, metal, stone }: Dress): void {
  const tables = [laid(cover), laid(ribbon), ramp(metal), ramp(stone)] as const;
  for (let at = 0; at < relief.length; at += 4) {
    if (relief[at + 3] === 0) continue;
    const grey = relief[at]! * 3;
    const [ofCover, ofRibbon, ofMetal] = [zones[at]!, zones[at + 1]!, zones[at + 2]!];
    const ofStone = Math.max(0, 255 - ofCover - ofRibbon - ofMetal);
    const all = ofCover + ofRibbon + ofMetal + ofStone;
    for (let channel = 0; channel < 3; channel++) {
      relief[at + channel] = (tables[0][grey + channel]! * ofCover + tables[1][grey + channel]! * ofRibbon + tables[2][grey + channel]! * ofMetal + tables[3][grey + channel]! * ofStone) / all;
    }
  }
}
