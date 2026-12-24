import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { worstMistakes } from "../../lib/review/reviewedMove";
import { foundMove } from "./findings";
import { playBoth } from "./randomGames";

const review: MatchReview = { matchId: "m", rounds: 1, seat: 0, names: ["Marta", null, null, null], decisions: [...playBoth(3).single.decisions] };
const open = review.decisions.flatMap(({ legal }, index) => (legal.length > 1 ? [index] : []));

describe("the mistakes the window shows", () => {
  it("are the three costliest, the costliest first, with the tiles and both chances", () => {
    const [a, b, c, d] = open as [number, number, number, number];
    const moves = [foundMove(review, a, { before: 0.5, after: 0.6 }), foundMove(review, b, { before: 0.2, after: 0.6 }), foundMove(review, c), foundMove(review, d, { before: 0.1, after: 0.9 })];
    const worst = worstMistakes(review, { bids: [], moves });
    expect(worst.map(({ index }) => index)).toEqual([d, b, a]);
    expect(worst[0]).toMatchObject({ played: review.decisions[d]!.played, before: 0.1, after: 0.9, mistake: "plain" });
  });

  it("are none that leave the bid as likely, for the window has only the chance to tell of", () => {
    expect(worstMistakes(review, { bids: [], moves: [foundMove(review, open[0]!, { before: 0.5, after: 0.57 })] })).toEqual([]);
  });
});
