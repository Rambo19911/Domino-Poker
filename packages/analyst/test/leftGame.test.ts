import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { analyseGame, choicesOf } from "../src/gameAnalysis.ts";
import { tricksOf, verdictOf } from "../src/gameView.ts";
import { judgeBid } from "../src/reviewEngine.ts";
import { playedInRoom } from "./roomGame.ts";

/** What a player reads of a game that they left after three tricks of round `leaves`. `isLate`: in that round the clock bid for them. */
const leftIn = (leaves: number, isLate = false): MatchReview =>
  playedInRoom(({ coreState: { phase, currentRound, completedTricks } }) => {
    if (currentRound !== leaves) return "plays";
    if (completedTricks.length === 3) return "leaves";
    return isLate && phase === "bidding" ? "nothing" : "plays";
  })();

/** The whole game with its bids judged, and the round that was left. */
const judged = (review: MatchReview, round: number) => {
  const bids = choicesOf(review).flatMap((one) => (one.kind === "bid" ? [judgeBid(review, one.round, "quick")] : []));
  const analysis = analyseGame(review, { bids, moves: [] });
  return { verdict: verdictOf(review, analysis), left: analysis.rounds.find((one) => one.round === round)! };
};

describe("a game that the player left", () => {
  it.each([1, 2])("has their own bid of round %i, the one they left, judged like every other", (round) => {
    const { verdict, left } = judged(leftIn(round), round);
    expect(left).toMatchObject({ bidBy: "player", end: null });
    expect(left.bidding!.grade).not.toBeNull();
    expect(verdict).toMatchObject({ areBidsKnown: true, choices: round });
    expect(verdict.summary).not.toBe("tilesOnly");
  });

  it("does not judge the bid that the clock made in it", () => {
    const { verdict, left } = judged(leftIn(1, true), 1);
    expect(left).toMatchObject({ bidBy: "clockOrBot", bidding: { grade: null, loss: 0 } });
    expect(verdict.areBidsKnown).toBe(true);
  });

  it("shows its tricks as far as the player played", () => {
    const review = leftIn(2);
    const tricks = tricksOf(review, judged(review, 2).left);
    expect(tricks.map(({ own }) => own === null)).toEqual([false, false, false]);
  });
});
