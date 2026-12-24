import { matchReviewSchema, type MatchReview } from "@domino-poker/shared";

import { unpackReview, type PackedReview } from "./packedReview";
import type { ReviewedMove } from "./reviewedMove";

/**
 * A finished game with one mistake of each kind, and what the analysis found in it: shown to who has
 * not bought the analysis, with nothing computed. A test goes over the game again and compares.
 */
export const EXAMPLE_GAME: PackedReview = {
  matchId: "example",
  seat: 0,
  names: ["You", null, null, null],
  rounds: [
    { lead: 2, bids: "0322", hand: "22232425261213", plays: "01 16 12 11 14 00 35 13 454 34 24 04 464 55 23 15 666 02 36 26 066 03 56 22 333 25 05 44" },
    { lead: 1, bids: "0324", hand: "03044546555623", plays: "252 22 02 23 444 11 45 24 666 56 26 36 066 46 13 05 14 34 00 03 01 04 15 33 16 35 12 55" },
    { lead: 1, bids: "1105", hand: "03040506660001", plays: "333 36 12 03 022 00 26 23 055 55 35 11 13 01 46 22 14 04 34 24 15 06 45 25 16 66 56 44" },
    { lead: 3, bids: "3010", hand: "15162204050611", plays: "14 11 12 00 363 03 15 13 16 46 26 01 066 56 44 24 454 34 25 04 555 35 02 05 666 33 23 22" },
    { lead: 1, bids: "5023", hand: "11555666000102", plays: "353 33 23 00 01 45 16 15 444 24 11 46 666 04 26 06 555 05 25 12 13 02 03 22 14 56 34 36" },
    { lead: 3, bids: "1051", hand: "23242526660001", plays: "222 25 02 12 455 35 00 05 01 15 11 34 565 44 23 16 030 13 33 24 14 36 26 04 555 46 66 06" },
    { lead: 2, bids: "3200", hand: "23240611121314", plays: "333 16 23 03 565 12 05 45 11 00 44 46 01 34 66 13 244 04 26 22 14 15 35 25 020 36 55 06" }
  ]
};

export const EXAMPLE_WORST: readonly ReviewedMove[] = [
  { index: 28, played: { tile: { side1: 0, side2: 0 } }, best: { tile: { side1: 0, side2: 1 } }, before: 0.192, after: 0.477, mistake: "trump" },
  { index: 24, played: { tile: { side1: 0, side2: 6 }, declaredNumber: 6 }, best: { tile: { side1: 2, side2: 2 } }, before: 0.528, after: 0.803, mistake: "lead" },
  { index: 46, played: { tile: { side1: 2, side2: 4 }, declaredNumber: 4 }, best: { tile: { side1: 0, side2: 6 }, declaredNumber: 0 }, before: 0.342, after: 0.789, mistake: "plain" }
];

export const exampleReview = (): MatchReview => matchReviewSchema.parse(unpackReview(EXAMPLE_GAME));
