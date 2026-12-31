import type { MatchReview } from "@domino-poker/shared";

import { analyseGame, type Findings } from "./gameAnalysis.ts";
import { verdictOf } from "./gameView.ts";

/** The tiles of a hand. */
const TILES = 7;

/**
 * What a game counts in a ranking. `lost`: the points lost in bids and tiles together, the very number that the review's
 * window shows for the same findings; for a review with the clock's choices (`clockToo`) those are in it. `rounds`: only
 * those whose bid and seven tiles are all in the review, so whoever leaves a bad hand to the autopilot or a bot keeps its
 * faults and gains no round.
 */
export function lostIn(review: MatchReview, findings: Findings): { readonly rounds: number; readonly lost: number } {
  const { decisions, playedRounds = [] } = review;
  const whole = playedRounds.filter(({ round, ownBid }) => ownBid && decisions.filter((one) => one.round === round).length === TILES);
  return { rounds: whole.length, lost: verdictOf(review, analyseGame(review, findings)).lost };
}
