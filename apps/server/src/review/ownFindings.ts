import type { BidAnalysis, Findings } from "@domino-poker/analyst/gameAnalysis";
import { roundsOf } from "@domino-poker/analyst/rounds";
import type { MatchReview } from "@domino-poker/shared";

/** The same finished game twice, as `ReviewOptions` tells them apart. */
export interface BothReviews {
  /** The one the player's window shows. */
  readonly own: MatchReview;
  /** The one the Analyst judges for the ranking, with what the clock chose. */
  readonly clockToo: MatchReview;
}

/**
 * What was found in the review with the clock's choices, as the page would find it in the player's own: without what the
 * clock chose, and each tile by its number there. The search hangs on the round and the trick alone (`judgeBid`), so the
 * rest is the same.
 */
export function ownFindings({ own, clockToo }: BothReviews, { bids, moves }: Findings): Findings {
  const chooserOf = new Map(roundsOf(own).map(({ round, bidBy }) => [round, bidBy]));
  const placeOf = ({ round, trick }: MatchReview["decisions"][number]): string => `${round}/${trick}`;
  const indexAt = new Map(own.decisions.map((decision, index) => [placeOf(decision), index]));
  return {
    bids: bids.filter(({ round }) => chooserOf.has(round)).map((bid) => (chooserOf.get(bid.round) === "player" ? bid : notJudged(bid))),
    moves: moves.flatMap((move) => {
      const index = indexAt.get(placeOf(clockToo.decisions[move.index]!));
      return index === undefined ? [] : [{ ...move, index }];
    })
  };
}

/** `best` stays: the window marks it among the bids there were, whoever made the one that was played. */
const notJudged = ({ withoutEye: _withoutEye, ...bid }: BidAnalysis): BidAnalysis => ({ ...bid, grade: null, loss: 0, reasons: [] });
