import { CLASSIC_CONFIG, FIVES_CONFIG, type Rules } from "@domino-poker/core/classic";

/** The points each game's matches can be played to, and the ones chosen at first. */
export const TARGET_RANGES = { classic: CLASSIC_CONFIG.target, fives: FIVES_CONFIG.target } as const satisfies Record<Rules, object>;

/** The points chosen for each game: a choice for one says nothing of the other. */
export type Targets = Readonly<Record<Rules, number>>;

export const FIRST_TARGETS: Targets = { classic: TARGET_RANGES.classic.default, fives: TARGET_RANGES.fives.default };

const { min, max, step } = CLASSIC_CONFIG.target;

/** The points a match of either game can be played to (R11): 50 to 300, by 50. */
export const TARGETS: readonly number[] = Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step);
