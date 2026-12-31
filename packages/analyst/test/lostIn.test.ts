import { legalMoves } from "@domino-poker/core/multiplayer";
import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { EXAMPLE_FINDINGS } from "../src/exampleFindings.ts";
import { exampleReview } from "../src/exampleReview.ts";
import { analyseGame, choicesOf, type Findings } from "../src/gameAnalysis.ts";
import { verdictOf } from "../src/gameView.ts";
import { lostIn } from "../src/lostIn.ts";
import { judgeBid } from "../src/reviewEngine.ts";
import { foundBid, foundMove } from "./findings.ts";
import { playedInRoom, ROUNDS } from "./roomGame.ts";

const CLOCK_TOO = { clockToo: true };

/** What the search might find in a review: `lossAt` for a tile, by its place in the game. Every bid that is judged costs 6. */
function findingsIn(review: MatchReview, lossAt: (place: string) => number): Findings {
  const placeOf = (index: number): string => `${review.decisions[index]!.round}/${review.decisions[index]!.trick}`;
  const choices = choicesOf(review);
  return {
    bids: choices.flatMap((one) => (one.kind === "bid" ? [review.playedRounds!.find(({ round }) => round === one.round)!.ownBid ? foundBid(one.round, 6) : foundBid(one.round, 0, { grade: null })] : [])),
    moves: choices.flatMap((one) => (one.kind === "move" ? [foundMove(review, one.index, { before: 0, after: lossAt(placeOf(one.index)) / 10 })] : []))
  };
}

const placesOf = ({ decisions }: MatchReview): string[] => decisions.map(({ round, trick }) => `${round}/${trick}`);

describe("the points lost in a game", () => {
  it("are those of the player's own window, whole points of bids and tiles together", () => {
    const review = exampleReview();
    const { lost, inBids, inTiles } = verdictOf(review, analyseGame(review, EXAMPLE_FINDINGS));
    expect(lostIn(review, EXAMPLE_FINDINGS)).toEqual({ rounds: 7, lost });
    expect(inBids).toBeGreaterThan(0);
    expect(inTiles).toBeGreaterThan(0);
    expect(lost).toBe(inBids + inTiles);
  });

  it("leave out the crumbs that are no fault", () => {
    const review = exampleReview();
    expect(lostIn(review, { bids: [foundBid(1, 1.9, { grade: "good" }), foundBid(2, 4.6)], moves: [] })).toEqual({ rounds: 7, lost: 5 });
  });

  it("hold two tiles that the clock played, which are not in the player's own list of faults", () => {
    const byClock: string[] = [];
    const review = playedInRoom((state) => {
      const { currentRound, completedTricks, phase } = state.coreState;
      if (phase !== "playing" || byClock.length === 2 || legalMoves(state, "1").length < 2) return "plays";
      byClock.push(`${currentRound}/${completedTricks.length + 1}`);
      return "nothing";
    });
    const [own, ranked] = [review(), review(CLOCK_TOO)];
    expect(byClock).toHaveLength(2);
    expect(placesOf(ranked).filter((place) => !placesOf(own).includes(place))).toEqual(byClock);

    const lossAt = (place: string): number => (byClock.includes(place) ? 10 : 0);
    const bids = 6 * ROUNDS;
    expect(lostIn(ranked, findingsIn(ranked, lossAt))).toEqual({ rounds: ROUNDS, lost: bids + 20 });
    expect(verdictOf(own, analyseGame(own, findingsIn(own, lossAt)))).toMatchObject({ lost: bids, inTiles: 0 });
  });

  it("hold a bid that the clock made, which the player's own window does not judge", () => {
    const review = playedInRoom(({ coreState: { phase, currentRound } }) => (phase === "bidding" && currentRound === 1 ? "nothing" : "plays"));
    expect(judgeBid(review(), 1, "quick")).toMatchObject({ grade: null, loss: 0 });
    expect(judgeBid(review(CLOCK_TOO), 1, "quick").grade).not.toBeNull();
  });

  it("hold nothing of the autopilot, and the faults of a round left to it, which is not counted as one", () => {
    // Three turns run out, a bid and two tiles: then the autopilot has the seat.
    const ranked = playedInRoom(() => "nothing")(CLOCK_TOO);
    expect(placesOf(ranked)).toEqual(["1/1", "1/2"]);
    expect(lostIn(ranked, findingsIn(ranked, () => 0))).toEqual({ rounds: 0, lost: 6 });
  });

  it("hold nothing of the bot that has the seat after the player has left, and the faults of the round they left, which is not counted as one", () => {
    const ranked = playedInRoom(({ coreState }) => (coreState.completedTricks.length === 3 ? "leaves" : "plays"))(CLOCK_TOO);
    expect(placesOf(ranked)).toEqual(["1/1", "1/2", "1/3"]);
    expect(lostIn(ranked, findingsIn(ranked, () => 0))).toEqual({ rounds: 0, lost: 6 });
  });

  it("count the rounds before the one the player left", () => {
    const ranked = playedInRoom(({ coreState }) => (coreState.currentRound === 2 && coreState.completedTricks.length === 3 ? "leaves" : "plays"))(CLOCK_TOO);
    expect(lostIn(ranked, findingsIn(ranked, () => 0))).toEqual({ rounds: 1, lost: 12 });
  });

  it("count no round whose bid the player did not make, or of which nobody wrote down who did", () => {
    const review = exampleReview();
    const { playedRounds, ...older } = review;
    const nothing = { bids: [], moves: [] };
    expect(lostIn({ ...review, playedRounds: playedRounds!.map((one) => ({ ...one, ownBid: one.round !== 3 })) }, nothing).rounds).toBe(6);
    expect(lostIn(older, nothing).rounds).toBe(0);
  });
});
