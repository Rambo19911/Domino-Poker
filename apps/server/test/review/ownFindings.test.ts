import { analyseGame, choicesOf, type Findings } from "@domino-poker/analyst/gameAnalysis";
import { verdictOf } from "@domino-poker/analyst/gameView";
import { EFFORT, judgeBid, judgeMove } from "@domino-poker/analyst/reviewEngine";
import { legalMoves } from "@domino-poker/core/multiplayer";
import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { playedInRoom, type Does } from "../../../../packages/analyst/test/roomGame.js";
import { ownFindings } from "../../src/review/ownFindings.js";

/** The real engine, that thinks less. */
const SHORT = { ...EFFORT, quick: 100, tile: 100, bid: 400 } as unknown as typeof EFFORT;
const lookOver = (review: MatchReview): Findings => {
  const choices = choicesOf(review);
  return {
    bids: choices.flatMap((one) => (one.kind === "bid" ? [judgeBid(review, one.round, "deep", SHORT)] : [])),
    moves: choices.flatMap((one) => (one.kind === "move" ? [judgeMove(review, one.index, "deep", SHORT)] : []))
  };
};

/** The clock bids in the first round and the last one, and plays one tile in between that the player could have chosen. */
const now = (): ((state: Parameters<Parameters<typeof playedInRoom>[0]>[0]) => Does) => {
  let hasPlayed = false;
  return (state) => {
    const { phase, currentRound } = state.coreState;
    if (phase === "bidding") return currentRound === 2 ? "plays" : "nothing";
    if (currentRound !== 2 || hasPlayed || legalMoves(state, "1").length < 2) return "plays";
    hasPlayed = true;
    return "nothing";
  };
};

describe("what the server found, for the player's own window", () => {
  it("is what the page would find by itself, where the clock has bid and played for them", () => {
    const review = playedInRoom(now(), 3);
    const [own, clockToo] = [review(), review({ clockToo: true })];
    const found = lookOver(clockToo);
    // A fault of the clock is among them, and its tile moves the numbers of all that come later.
    expect(found.bids[0]).toMatchObject({ round: 1, grade: "mistake" });
    expect(clockToo.decisions.length).toBe(own.decisions.length + 1);

    const [fromServer, fromPage] = [ownFindings({ own, clockToo }, found), lookOver(own)];
    expect(fromServer).toEqual(fromPage);
    expect(verdictOf(own, analyseGame(own, fromServer))).toEqual(verdictOf(own, analyseGame(own, fromPage)));
  }, 60_000);

  it("does not say what the clock would have bid without Crystal Eye", () => {
    const review = playedInRoom(now())();
    const bid = judgeBid(review, 1, "deep", SHORT);
    expect(ownFindings({ own: review, clockToo: review }, { bids: [{ ...bid, withoutEye: 3 }], moves: [] })).toEqual({ bids: [bid], moves: [] });
    expect(bid.grade).toBeNull();
  });

  it("holds nothing of a round in which the clock did everything they were there for", () => {
    const review = playedInRoom(({ coreState: { currentRound, completedTricks } }) => {
      if (currentRound === 1) return "plays";
      return completedTricks.length === 1 ? "leaves" : "nothing";
    });
    const [own, clockToo] = [review(), review({ clockToo: true })];
    expect(clockToo.decisions.length).toBe(8);
    const fromServer = ownFindings({ own, clockToo }, lookOver(clockToo));
    expect(fromServer.bids.map(({ round }) => round)).toEqual([1]);
    expect(fromServer).toEqual(lookOver(own));
  }, 60_000);

  it("is the very same where the clock did nothing", () => {
    const review = playedInRoom(() => "plays")();
    const found = lookOver(review);
    expect(ownFindings({ own: review, clockToo: review }, found)).toEqual(found);
  }, 60_000);
});
