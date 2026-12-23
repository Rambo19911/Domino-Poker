import { describe, expect, it } from "vitest";

import { EXAMPLE_WORST, exampleReview } from "../../lib/review/exampleReview";
import { reviewMove } from "../../lib/review/reviewEngine";
import { summarize } from "../../lib/review/reviewedMove";

describe("the example shown to who has not bought the analysis", () => {
  it("is a real game with what the analysis really finds in it, one mistake of each kind", () => {
    const review = exampleReview();
    const { worst } = summarize(review.decisions.map((_decision, index) => reviewMove(review, index)));
    expect(worst).toEqual(EXAMPLE_WORST);
    expect(new Set(worst.map(({ mistake }) => mistake)).size).toBe(3);
  }, 60_000);
});
