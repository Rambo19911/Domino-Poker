import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

const { min, max, step } = CLASSIC_CONFIG.target;

/** The points a match can be played to (R11): 50 to 300, by 50. */
export const TARGETS: readonly number[] = Array.from({ length: (max - min) / step + 1 }, (_, i) => min + i * step);
