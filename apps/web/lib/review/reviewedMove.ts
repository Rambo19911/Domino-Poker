import type { MatchReview, ReviewDecision } from "@domino-poker/shared";

/** What looking at a finished game finds. It holds no texts and none of the search, so the page can use it freely. */

export type ReviewMove = ReviewDecision["played"];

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
  /** The same as `played` when nothing was better. */
  readonly best: ReviewMove;
  /** With the move played. */
  readonly before: number;
  /** With the best one. */
  readonly after: number;
  /** How much more often the bid is made with the best one, 0 to 1. */
  readonly gap: number;
  /** `null`: no mistake, or none the numbers can tell from their own noise. */
  readonly mistake: MistakeKind | null;
  /** How many times over `gap` is what a mistake takes: a mistake is above 1, and the higher the surer. */
  readonly sureness: number;
}

/**
 * A tile that is never a mistake, and is not looked at any further.
 * `forced`: the rules left no other;
 * `decided`: the bid was already made or lost, whatever was played.
 */
export interface SkippedMove {
  readonly index: number;
  readonly skipped: "forced" | "decided";
}

export type ReviewOutcome = ReviewedMove | SkippedMove;

export interface MistakeSummary {
  /** The biggest mistakes, the biggest first, at most `WORST_MISTAKES`. Empty: a clean game. */
  readonly worst: readonly ReviewedMove[];
  readonly mistakes: number;
  /** How many moves were looked at, and how many were not and why. */
  readonly reviewed: number;
  readonly forced: number;
  readonly decided: number;
}

export const WORST_MISTAKES = 3;

/** What can be told without any search. `null`: the move has to be looked at. */
export function skipReason({ legal, bids, tricksWon, hand }: ReviewDecision, seat: MatchReview["seat"]): SkippedMove["skipped"] | null {
  if (legal.length === 1) return "forced";
  const needed = bids[seat]! - tricksWon[seat]!;
  return needed < 0 || needed > hand.length ? "decided" : null;
}

export function summarize(outcomes: readonly ReviewOutcome[]): MistakeSummary {
  const reviewed = outcomes.filter((outcome) => "gap" in outcome);
  const mistakes = reviewed.filter(({ mistake }) => mistake !== null);
  const skipped = (reason: SkippedMove["skipped"]) => outcomes.filter((outcome) => "skipped" in outcome && outcome.skipped === reason).length;
  return {
    worst: [...mistakes].sort((one, other) => other.gap - one.gap || one.index - other.index).slice(0, WORST_MISTAKES),
    mistakes: mistakes.length,
    reviewed: reviewed.length,
    forced: skipped("forced"),
    decided: skipped("decided")
  };
}
