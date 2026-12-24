import { isTrump } from "@domino-poker/core";
import type { MatchReview } from "@domino-poker/shared";

import type { Findings, MoveAnalysis, ReviewMove } from "./gameAnalysis";

/** The few tiles that cost the chance to make the bid the most: what the window shows of a `GameAnalysis`. */

/**
 * What there is to say of a mistake, beside the better move:
 * `trump`: it was a trump, and the player still needed tricks;
 * `lead`: it opened a trick the player needed with a tile that is easier to beat;
 * `plain`: nothing more.
 */
export type MistakeKind = "plain" | "trump" | "lead";

/** A tile the player chose, beside the best one they could have played. The chances are of making the bid, 0 to 1. */
export interface ReviewedMove {
  /** Which of the game's `decisions`. */
  readonly index: number;
  readonly played: ReviewMove;
  readonly best: ReviewMove;
  /** With the move played. */
  readonly before: number;
  /** With the best one. */
  readonly after: number;
  readonly mistake: MistakeKind;
}

export const WORST_MISTAKES = 3;
/** A mistake that is shown costs at least this much of the chance to make the bid. */
const LEAST_GAP = 0.08;

/** The biggest mistakes, the biggest first. */
export function worstMistakes(review: MatchReview, { moves }: Findings): ReviewedMove[] {
  return moves
    .filter(({ grade, played, best, options }) => (grade === "mistake" || grade === "inaccurate") && options[best]!.makesBid - options[played]!.makesBid >= LEAST_GAP)
    .sort((one, other) => other.loss - one.loss || one.index - other.index)
    .slice(0, WORST_MISTAKES)
    .map((found) => {
      const { legal } = review.decisions[found.index]!;
      return {
        index: found.index,
        played: legal[found.played]!,
        best: legal[found.best]!,
        before: found.options[found.played]!.makesBid,
        after: found.options[found.best]!.makesBid,
        mistake: kindOf(review, found)
      };
    });
}

function kindOf({ decisions, seat }: MatchReview, { index, played, reasons }: MoveAnalysis): MistakeKind {
  const { bids, tricksWon, legal } = decisions[index]!;
  if (bids[seat]! <= tricksWon[seat]!) return "plain";
  if (reasons.some(({ kind }) => kind === "trumpWasted")) return "trump";
  return reasons.some(({ kind }) => kind === "easyToBeat" || kind === "aceNotLed") && !isTrump(legal[played]!.tile) ? "lead" : "plain";
}
