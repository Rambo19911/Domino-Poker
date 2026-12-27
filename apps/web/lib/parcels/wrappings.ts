import type { ParcelKind } from "./parcelKind";

/** The side of a part's picture, which is the unit of the places below. */
export const PICTURE_SIDE = 640;

export type Spot = readonly [x: number, y: number];

export interface Wrapping {
  /** It falls into the middle of the window, and its picture is this large there; without it, it opens beside its place. */
  readonly middle?: number;
  /** From the press until the lid jumps, in milliseconds, when what is in it is known by then. */
  readonly burst: number;
  /** For so long before that it draws itself together. */
  readonly draws: number;
  /** How long it stays open, in milliseconds; null: until a button is pressed. */
  readonly hold: number | null;
  readonly coins: number;
  /** The bright specks that fly out, and what they and the light are coloured in; the same in every look. */
  readonly specks: number;
  readonly speckColors: readonly string[];
  readonly light: string;
  /** How high the light and the coins go. */
  readonly reach: number;
  /** On its pictures: the near edge of the open mouth from the left to the right, the mouth's middle, where the bow is tied on, and where it stands. */
  readonly near: readonly Spot[];
  readonly mouth: Spot;
  readonly knot: Spot;
  readonly foot: Spot;
  /** Its highest and lowest point, in parts of the picture's side. */
  readonly top: number;
  readonly low: number;
}

const GOLD = ["#ffd27a", "#fff0c4", "#ffb84a"];

export const WRAPPINGS: Readonly<Record<ParcelKind, Wrapping>> = {
  small: {
    burst: 330,
    draws: 140,
    hold: 1_500,
    coins: 10,
    specks: 14,
    speckColors: GOLD,
    light: "#ffd98a",
    reach: 0.55,
    near: [[152.7, 314.8], [285.7, 399], [492, 339.8]],
    mouth: [320, 327.1],
    knot: [320, 312.1],
    foot: [320, 512.4],
    top: 50 / 160,
    low: 151 / 160
  },
  club: {
    middle: 440,
    burst: 1_040,
    draws: 130,
    hold: 2_700,
    coins: 26,
    specks: 34,
    speckColors: GOLD,
    light: "#ffd27a",
    reach: 0.85,
    near: [[106.6, 314.8], [254.3, 433.8], [544.7, 362.1]],
    mouth: [320, 337.8],
    knot: [320, 320.9],
    foot: [320, 512.4],
    top: 41 / 160,
    low: 158 / 160
  },
  casket: {
    middle: 500,
    burst: 1_200,
    draws: 130,
    hold: 3_600,
    coins: 54,
    specks: 60,
    speckColors: GOLD,
    light: "#ffcf70",
    reach: 1.15,
    near: [[144.3, 322.4], [162.4, 378.1], [282.3, 412.6], [428.6, 399.9], [501.1, 350]],
    mouth: [320, 336],
    knot: [320, 216.1],
    foot: [320, 512.4],
    top: 40 / 160,
    low: 1
  },
  egg: {
    middle: 540,
    burst: 1_330,
    draws: 130,
    hold: null,
    coins: 0,
    specks: 110,
    speckColors: ["#7fb2ff", "#69f0ae", "#c89bff", "#ffffff"],
    light: "#9fc4ff",
    reach: 1.4,
    near: [
      [181.1, 357.9], [183.7, 366.8], [189.9, 375.4], [199.4, 383.6], [212.2, 391.1], [227.9, 397.7], [246.2, 403.3], [266.7, 407.5], [288.7, 410.4], [311.6, 411.7],
      [334.7, 411.5], [357.4, 409.8], [379.1, 406.5], [399, 401.9], [416.7, 396], [431.6, 389.1], [443.6, 381.4], [452.2, 373.1], [457.3, 364.3], [459, 355.5]
    ],
    mouth: [320, 352.3],
    knot: [320, 191.8],
    foot: [320, 526.9],
    top: 12 / 160,
    low: 151 / 160
  }
};

/** From where it stands up to its mouth, for a picture of this size. */
export const mouthHeight = ({ foot, mouth }: Wrapping, size: number): number => ((foot[1] - mouth[1]) / PICTURE_SIDE) * size;
/** Half the width of its mouth, on its pictures. */
export const mouthHalf = ({ near }: Wrapping): number => (near[near.length - 1]![0] - near[0]![0]) / 2;
