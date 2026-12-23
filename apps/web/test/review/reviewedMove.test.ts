import { describe, expect, it } from "vitest";

import { summarize, type ReviewedMove, type ReviewOutcome } from "../../lib/review/reviewedMove";

const tile = { tile: { side1: 1, side2: 2 } };
const looked = (index: number, gap: number, mistake: ReviewedMove["mistake"]): ReviewedMove => ({ index, played: tile, best: tile, before: 0, after: gap, gap, mistake, sureness: gap / 0.08 });

describe("what a game's review comes to", () => {
  it("is the three biggest mistakes, the biggest first, and how many moves were looked at and left out", () => {
    const outcomes: ReviewOutcome[] = [
      looked(0, 0.1, "plain"),
      { index: 1, skipped: "forced" },
      looked(2, 0.4, "trump"),
      looked(3, 0.07, null),
      { index: 4, skipped: "decided" },
      looked(5, 0.2, "lead"),
      { index: 6, skipped: "forced" },
      looked(7, 0.2, "plain")
    ];
    const { worst, ...counts } = summarize(outcomes);
    expect(worst.map(({ index }) => index)).toEqual([2, 5, 7]);
    expect(counts).toEqual({ mistakes: 4, reviewed: 5, forced: 2, decided: 1 });
  });

  it("is a clean game when nothing was a mistake, however near one came", () => {
    expect(summarize([looked(0, 0.079, null), { index: 1, skipped: "forced" }])).toEqual({ worst: [], mistakes: 0, reviewed: 1, forced: 1, decided: 0 });
  });
});
