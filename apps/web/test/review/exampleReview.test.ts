import { describe, expect, it } from "vitest";

import { EXAMPLE_WORST, exampleReview } from "../../lib/review/exampleReview";
import { choicesOf } from "../../lib/review/gameAnalysis";
import { judgeMove } from "../../lib/review/reviewEngine";
import { worstMistakes } from "../../lib/review/reviewedMove";

describe("the example shown to who has not bought the analysis", () => {
  it("is a real game with what the analysis really finds in it, one mistake of each kind", () => {
    const review = exampleReview();
    const moves = choicesOf(review).flatMap((one) => (one.kind === "move" ? [judgeMove(review, one.index, "deep")] : []));
    expect(worstMistakes(review, { bids: [], moves })).toEqual(EXAMPLE_WORST);
    expect(new Set(EXAMPLE_WORST.map(({ mistake }) => mistake)).size).toBe(3);
  }, 120_000);
});
