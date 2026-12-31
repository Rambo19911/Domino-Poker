import { biddingPlace, bidsKnown, roundsOf } from "@domino-poker/analyst/rounds";
import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { analyseGame, choicesOf, gradeOf } from "../../lib/review/gameAnalysis";
import { habitsOf } from "../../lib/review/habits";
import { foundBid, foundMove } from "./findings";
import { playBoth } from "./randomGames";

function game(index: number): MatchReview {
  const { single, rounds } = playBoth(index);
  return { matchId: `g-${index}`, rounds, seat: 0, names: ["Marta", null, null, null], decisions: [...single.decisions], playedRounds: [...single.playedRounds] };
}
const review = game(1);
const open = choicesOf(review).flatMap((one) => (one.kind === "move" ? [one.index] : []));

describe("the rounds of a game", () => {
  it("are told with the tiles dealt, who led, and how they ended, as the game itself counted", () => {
    for (let index = 0; index < 30; index += 1) {
      const { single, before } = playBoth(index);
      const rounds = roundsOf(game(index));
      expect(rounds.reduce((sum, { end }) => sum + end!.points, 0)).toBe(single.game.players[0]!.totalScore);
      for (const { round, dealt, lead } of rounds) {
        expect(new Set(dealt.map(({ side1, side2 }) => `${side1}${side2}`)).size).toBe(7);
        expect(lead).toBe(before.find(({ currentRound }) => currentRound === round)!.dealerIndex);
      }
    }
  });

  it("know the bids made before the player's: who leads bids last", () => {
    const round = { ...roundsOf(review)[0]!, bids: [1, 2, 3, 4] as [number, number, number, number], lead: 1 };
    expect([2, 3, 0, 1].map((seat) => biddingPlace(round, seat))).toEqual([1, 2, 3, 4]);
    expect(bidsKnown(round, 0)).toEqual([null, null, 3, 4]);
    expect(bidsKnown(round, 1)).toEqual([1, null, 3, 4]);
    expect(bidsKnown(round, 2)).toEqual([null, null, null, null]);
  });

  it("tell neither the end nor whose bid it was where that was not written down", () => {
    const { playedRounds, ...older } = review;
    expect(playedRounds).toBeDefined();
    expect(roundsOf(older)[0]).toMatchObject({ round: 1, bidBy: "unknown", end: null });
  });
});

describe("the analysis of a game", () => {
  it("adds up what the bids and the tiles cost, and names the choice that decided each round", () => {
    const [first, second] = open as [number, number];
    const { round } = review.decisions[first]!;
    const analysis = analyseGame(review, { bids: [foundBid(round, 4)], moves: [foundMove(review, first, { before: 0.2, after: 0.8 }), foundMove(review, second)] });
    expect(analysis).toMatchObject({ lostInBids: 4, lostInMoves: 6, luck: 2 });
    expect(analysis.precision).toBeCloseTo(1 / 3);
    const own = analysis.rounds.find((one) => one.round === round)!;
    expect(own.deciding).toEqual({ kind: "move", index: first });
    expect(own.moves).toHaveLength(7);
    expect(own.moves.filter(({ isForced, found }) => isForced && found !== null)).toEqual([]);
  });

  it("tells nothing it does not know yet", () => {
    const analysis = analyseGame(review, { bids: [], moves: [] });
    expect(analysis).toMatchObject({ lostInBids: 0, lostInMoves: 0, precision: null, luck: null });
    expect(analysis.rounds[0]).toMatchObject({ bidding: null, deciding: null });
  });

  it("does not count a bid the clock made", () => {
    const analysis = analyseGame(review, { bids: [foundBid(1, 0, { grade: null })], moves: [foundMove(review, open[0]!)] });
    expect(analysis.precision).toBe(1);
  });

  it.each([[0, "best"], [1, "good"], [1.9, "good"], [2, "inaccurate"], [4.9, "inaccurate"], [5, "mistake"]] as const)("a loss of %s is %s", (loss, grade) => {
    expect(gradeOf(loss)).toBe(grade);
  });
});

describe("habits", () => {
  const wasted = { kind: "aceNotLed", ace: { side1: 5, side2: 5 }, holds: 0.8 } as const;
  const helped = { kind: "opponentHelped", seat: 1, needed: 1, withTrick: true, makes: 0.6, bestMakes: 0.4 } as const;
  const moves = [foundMove(review, open[0]!, { before: 0.4, after: 0.6, why: [wasted] }), foundMove(review, open[1]!, { before: 0.2, after: 0.6, why: [wasted, helped] })];

  it("are the reasons that come more than once, the costliest first, in one game", () => {
    expect(habitsOf([{ bids: [], moves }])).toEqual([{ kind: "aceNotLed", times: 2, points: 6 }]);
  });

  it("and in several", () => {
    const bids = [foundBid(1, 9, { bid: 2, best: 0 }), foundBid(2, 1.5, { bid: 2, best: 3, grade: "good" })];
    expect(habitsOf([{ bids, moves }, { bids, moves: moves.slice(1) }])).toEqual([
      { kind: "bidHigh", times: 2, points: 18 },
      { kind: "aceNotLed", times: 3, points: 10 },
      { kind: "opponentHelped", times: 2, points: 8 }
    ]);
  });

  it("have no part in what was good enough, however often", () => {
    const good = moves.map((one) => ({ ...one, loss: 1.5, grade: "good" as const }));
    expect(habitsOf([{ bids: [foundBid(1, 1.5, { grade: "good" }), foundBid(2, 1.5, { grade: "good" })], moves: good }])).toEqual([]);
  });
});
