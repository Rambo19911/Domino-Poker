import { describe, expect, it } from "vitest";

import { EXAMPLE_FINDINGS } from "../../lib/review/exampleFindings";
import { exampleReview } from "../../lib/review/exampleReview";
import { analyseGame, choicesOf } from "../../lib/review/gameAnalysis";
import { verdictOf } from "../../lib/review/gameView";
import { judgeBid, judgeMove } from "../../lib/review/reviewEngine";

describe("the example shown to who has not bought the analysis", () => {
  const review = exampleReview();

  it("is a real game with what the analysis really finds in it", () => {
    const choices = choicesOf(review);
    expect({
      bids: choices.flatMap((one) => (one.kind === "bid" ? [judgeBid(review, one.round, "deep")] : [])),
      moves: choices.flatMap((one) => (one.kind === "move" ? [judgeMove(review, one.index, "deep")] : []))
    }).toEqual(EXAMPLE_FINDINGS);
  }, 240_000);

  it("shows what is sold: a bid that lost points, a tile that lost many, and rounds played well", () => {
    const { rounds, worst } = verdictOf(review, analyseGame(review, EXAMPLE_FINDINGS));
    expect(worst?.choice.kind).toBe("move");
    expect(worst?.loss).toBeGreaterThan(20);
    expect(rounds.some(({ inBids, inTiles }) => inBids > 0 && inTiles === 0)).toBe(true);
    expect(rounds.filter(({ lost }) => lost === 0).length).toBeGreaterThanOrEqual(2);
  });
});
