import type { MatchReview } from "@domino-poker/shared";

import type { BidAnalysis, Grade, MoveAnalysis, MoveReason } from "../../lib/review/gameAnalysis";

/** What the search might have found, for tests of what is done with it. */

export function foundMove(review: MatchReview, index: number, more: Partial<MoveAnalysis> & { readonly before?: number; readonly after?: number; readonly why?: readonly MoveReason[] } = {}): MoveAnalysis {
  const { before = 0.5, after = 0.5, why = [], ...rest } = more;
  const { legal, played } = review.decisions[index]!;
  const at = Math.max(0, legal.findIndex(({ tile, declaredNumber }) => tile.side1 === played.tile.side1 && tile.side2 === played.tile.side2 && declaredNumber === played.declaredNumber));
  const best = after === before ? at : (at + 1) % legal.length;
  return {
    index,
    depth: "deep",
    options: legal.map((_one, nth) => ({ points: 0, ahead: nth === best ? 10 * after : 10 * before, makesBid: nth === best ? after : before, takesTrick: 0.5 })),
    played: at,
    best,
    loss: Math.round(100 * (after - before)) / 10,
    grade: after === before ? "best" : "mistake",
    reasons: why,
    ...rest
  };
}

export function foundBid(round: number, loss = 0, more: Partial<BidAnalysis> = {}): BidAnalysis {
  const grade: Grade = loss === 0 ? "best" : "mistake";
  return { round, depth: "deep", options: Array.from({ length: 8 }, (_none, bid) => ({ points: bid, ahead: bid, makesBid: 0.5 })), bid: 2, best: loss === 0 ? 2 : 1, loss, grade, reasons: [], hand: { worth: 5, usual: 3 }, ...more };
}
