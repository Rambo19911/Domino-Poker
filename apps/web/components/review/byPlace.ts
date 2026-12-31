import { standingBefore } from "@domino-poker/analyst/standing";
import type { MatchReview } from "@domino-poker/shared";

import type { BidAnalysis, MoveAnalysis, ReviewMove } from "../../lib/review/gameAnalysis";
import { handOf, type HeldTile, type TileChoice } from "../../lib/review/gameView";
import type { Words } from "../../lib/review/reasonText";

// In the last two rounds of a game a choice is judged by the place it brings, and the window still shows the points of every
// other one beside it. Where one of those brings more than the best one for the place, a sentence has to say why.

/** By less than this, in points, none is said to bring more: the search does not tell them apart. */
const CLEARLY = 1;

/** One of the bids or tiles whose points the window shows. */
interface Shown {
  readonly choice: number | ReviewMove;
  readonly points: number;
  readonly isBest: boolean;
}

/** `null`: the points are what counts, or none that is shown brings clearly more than the best one for the place. */
function moreThanBest(review: MatchReview, round: number, shown: readonly Shown[]): Words["values"] | null {
  if (standingBefore(review, round) === undefined) return null;
  const best = shown.find(({ isBest }) => isBest)!;
  const more = shown.reduce((top, one) => (one.points > top.points ? one : top), best);
  return more.points - best.points < CLEARLY ? null : { best: best.choice, more: more.choice };
}

export function bidByPlace(review: MatchReview, { round, options, bid, best }: BidAnalysis): Words | null {
  const values = moreThanBest(review, round, options.map(({ points }, choice) => ({ choice, points, isBest: choice === best })));
  return values && { key: bid === best ? "reviewBidPlaceRight" : "reviewBidPlaceBetter", values };
}

export function tileByPlace(review: MatchReview, found: MoveAnalysis): Words | null {
  const shown = handOf(review, found, found.index).flatMap(({ tile, choices }) => choices.map((one) => ({ choice: moveOf(tile, one), points: one.points, isBest: one.isBest })));
  const values = moreThanBest(review, review.decisions[found.index]!.round, shown);
  return values && { key: found.played === found.best ? "reviewTilePlaceRight" : "reviewTilePlaceBetter", values };
}

const moveOf = (tile: HeldTile["tile"], { number }: TileChoice): ReviewMove => (number === null ? { tile } : { tile, declaredNumber: number });
