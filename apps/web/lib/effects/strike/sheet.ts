/** The one picture that all the pieces of the scene are cut from: coins as they turn and as they melt, splashes, metal, lights. */
export const SHEET_PICTURE = "/assets/teams/crest/founding.webp";

export type Cut = readonly [x: number, y: number, width: number, height: number];

/** Pieces of one size in a row, with their gaps. */
const row = (count: number, x: number, y: number, width: number, height: number, step: number): readonly Cut[] => Array.from({ length: count }, (_, nth) => [x + nth * step, y, width, height] as const);

/** Where each piece lies on it. */
export const SHEET = {
  size: [1400, 1008],
  /** A coin, a twelfth of a turn after another. */
  turns: [...row(6, 732, 769, 96, 96, 102), ...row(6, 6, 906, 96, 96, 102)],
  /** The same coin as it melts, the first one still whole. It takes `COIN_IN_STEP` of the width, and what drips is below it. */
  steps: [...row(2, 956, 6, 146, 231, 152), ...row(3, 6, 532, 146, 231, 152)],
  splashes: [
    [462, 532, 203, 143],
    [164, 769, 206, 128],
    [671, 532, 199, 142],
    [376, 769, 189, 122],
    [6, 769, 152, 131],
    [1068, 532, 205, 135],
    [876, 532, 186, 142],
    [571, 769, 155, 112]
  ],
  /** What the blow leaves on the marble. */
  mark: [6, 6, 520, 520],
  /** Liquid gold, lying and running. Both go on at their edges. */
  molten: [650, 6, 300, 300],
  stream: [532, 6, 112, 440],
  /** Lights: a soft one, a long one. */
  soft: [618, 906, 96, 96],
  spark: [822, 906, 96, 14]
} as const satisfies Readonly<Record<string, Cut | readonly Cut[] | readonly [number, number]>>;
