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
    { lead: 2, bids: "6300", hand: "66004445461112", plays: "333 03 11 23 12 13 01 56 15 26 55 00 466 14 36 06 16 25 02 66 244 34 04 44 454" },
    { lead: 1, bids: "5200", hand: "22231112131415", plays: "050 02 33 14 232 16 01 26 044 34 45 11 12 00 35 36 030 56 24 13 222 06 46 25 15" },
    { lead: 0, bids: "1310", hand: "56660036440304", plays: "00 12 15 01 044 24 34 46 232 36 11 26 060 16 02 03 252 22 56 13 055 35 45 66 555 44" },
    { lead: 1, bids: "7003", hand: "13140506116600", plays: "01 45 12 14 00 56 26 16 066 55 36 15 222 11 02 24 055 35 25 23 030 44 33 13 666" },
    { lead: 1, bids: "3220", hand: "16222324061112", plays: "14 00 34 12 444 45 24 04 366 26 06 13 022 66 25 22 232 01 05 33 030 55 35 16 11" },
    { lead: 0, bids: "0141", hand: "46263334020304", plays: "464 24 12 44 252 00 26 22 455 33 05 55 565 35 02 16 233 13 36 03 14 01 04 11 060 15 66 34" },
    { lead: 2, bids: "1202", hand: "00010203555645", plays: "353 13 03 23 14 00 16 12 555 15 25 05 464 34 04 45 366 26 06 56 01 22 24 11 666 02" }
  ]
};

export const EXAMPLE_WORST: readonly ReviewedMove[] = [
  { index: 23, played: { tile: { side1: 0, side2: 6 }, declaredNumber: 6 }, best: { tile: { side1: 1, side2: 1 } }, before: 0, after: 0.8461250000000001, gap: 0.8461250000000001, sureness: 10.576562500000001, mistake: "lead" },
  { index: 0, played: { tile: { side1: 1, side2: 1 } }, best: { tile: { side1: 1, side2: 2 } }, before: 0.138875, after: 0.41054166666666664, gap: 0.2716666666666666, sureness: 3.3958333333333326, mistake: "trump" },
  { index: 44, played: { tile: { side1: 5, side2: 5 }, declaredNumber: 5 }, best: { tile: { side1: 0, side2: 1 } }, before: 0.1712916666666667, after: 0.36775, gap: 0.19645833333333332, sureness: 2.4557291666666665, mistake: "plain" }
];

export const exampleReview = (): MatchReview => matchReviewSchema.parse(unpackReview(EXAMPLE_GAME));
