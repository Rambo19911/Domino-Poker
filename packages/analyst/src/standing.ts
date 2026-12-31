import type { Standing } from "@domino-poker/ai";
import { score } from "@domino-poker/engine";
import type { MatchReview } from "@domino-poker/shared";

import { clampSeat } from "./playerView.ts";
import { roundsOf, tricksTaken, type RoundFacts } from "./rounds.ts";

/**
 * A day of the weekly league is seven rounds in which only the points count. Its games are named so by the server, and by a
 * page that keeps those of several accounts.
 */
const isOfLeague = ({ matchId }: MatchReview): boolean => matchId.startsWith("league:");

/**
 * How the game stood before one of its last two rounds. There a choice is judged by the place it brings and not by its points.
 * `undefined`: it is judged by its points, for the round is an earlier one, the game is of the league, or a round before was
 * not written down whole: an old game, or one in which the player chose no tile of it.
 */
export function standingBefore(review: MatchReview, round: number): Standing | undefined {
  const roundsLeft = review.rounds - round;
  if (isOfLeague(review) || (roundsLeft !== 0 && roundsLeft !== 1)) return undefined;
  const before = roundsOf(review).filter((one) => one.round < round);
  const totals: Standing["totals"] = [0, 0, 0, 0];
  for (const facts of before) {
    const points = pointsIn(review, facts);
    if (points === null) return undefined;
    points.forEach((more, seat) => (totals[clampSeat(seat)] += more));
  }
  return before.length === round - 1 ? { totals, roundsLeft } : undefined;
}

/** What a round brought, by seat; `null`: it is not there to its end. */
function pointsIn({ playedRounds = [] }: MatchReview, { round, bids }: RoundFacts): number[] | null {
  const taken = tricksTaken(playedRounds.find((one) => one.round === round)?.plays ?? []);
  return taken && taken.map((tricks, seat) => score(bids[seat]!, tricks));
}
