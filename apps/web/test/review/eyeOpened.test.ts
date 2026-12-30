import type { MatchReview, ReviewEyeTile } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { justOpened } from "../../lib/review/gameAnalysis";
import { reviewOf, type Position } from "./obviousMistakes";

/**
 * The player to the left leads every trick, and the player is always the last. 4-4 was turned up by Lightning after the
 * second trick; the others are open to the player's team alone.
 */
const POSITION: Position = {
  why: "",
  lead: 1,
  bids: "1600",
  hand: "01 16 25 36 04 33 03",
  plays: "00 12 13 01  11 14 15 16  55 45 35 25  66 56 46 36  44 34 24 04  233 22 02 33",
  revealed: "0:324 0:346 5:234 8:144 11:222 12:256"
};
const opened = (seat: 1 | 2 | 3, name: string, after: number | null): ReviewEyeTile => ({ seat, tile: { side1: Number(name[0]), side2: Number(name[1]) }, after });
const BEFORE_BID = opened(3, "24", null);
const AFTER_BID = opened(3, "46", 0);
const BY_MATE = opened(2, "34", 5);
const IN_OWN_TURN = opened(2, "22", 11);
/** Opened as its holder was about to play it. */
const PLAYED_AT_ONCE = opened(2, "56", 12);

function reviewWith(...eyeTiles: ReviewEyeTile[]): MatchReview {
  const review = reviewOf(POSITION);
  return { ...review, playedRounds: [{ ...review.playedRounds![0]!, ...(eyeTiles.length === 0 ? {} : { eyeTiles }) }] };
}
const justOpenedAt = (review: MatchReview) => review.decisions.map((_one, index) => justOpened(review, { kind: "move", index }));

describe("the tiles just opened with Crystal Eye", () => {
  it("belong to the bid, or to the first tile the player chose after them, and to nothing later", () => {
    const review = reviewWith(BEFORE_BID, AFTER_BID, BY_MATE, IN_OWN_TURN, PLAYED_AT_ONCE);
    expect(review.decisions.map(({ revealed }) => revealed.length)).toEqual([2, 3, 5, 4, 1, 0]);
    expect(justOpened(review, { kind: "bid", round: 1 })).toEqual([BEFORE_BID]);
    expect(justOpenedAt(review)).toEqual([[AFTER_BID], [BY_MATE], [IN_OWN_TURN], [], [], []]);
  });

  it("are none where the clock played the very turn they were opened in", () => {
    const review = reviewWith(opened(3, "46", 3));
    expect(justOpenedAt(review)[0]).toHaveLength(1);
    expect(justOpenedAt({ ...review, decisions: review.decisions.slice(1) })).toEqual([[], [], [], [], []]);
  });

  it("are never what Lightning turned up, and none in a game kept before whole rounds were", () => {
    const { playedRounds: _rounds, ...older } = reviewWith();
    for (const review of [reviewWith(), older]) {
      expect(justOpened(review, { kind: "bid", round: 1 })).toEqual([]);
      expect(justOpenedAt(review).flat()).toEqual([]);
    }
  });
});
