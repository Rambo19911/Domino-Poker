import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { analyseGame, type BidAnalysis, type Findings, type MoveAnalysis } from "../src/gameAnalysis.ts";
import { biddingOrder, handOf, tableOf, tricksOf, verdictOf, worstFirst } from "../src/gameView.ts";
import { exampleReview } from "../src/exampleReview.ts";
import { foundBid, foundMove } from "./findings.ts";
import { OBVIOUS_MISTAKES, reviewOf, type Position } from "./obviousMistakes.ts";

const example = exampleReview();
const viewOf = (review: MatchReview, bids: readonly BidAnalysis[], moves: readonly MoveAnalysis[] = []) => {
  const findings: Findings = { bids, moves };
  return verdictOf(review, analyseGame(review, findings));
};
/** A bid for each round of the example, those of `losses` costing so much. */
const bidsLosing = (losses: Readonly<Record<number, number>>, more: Partial<BidAnalysis> = {}): BidAnalysis[] => [1, 2, 3, 4, 5, 6, 7].map((round) => foundBid(round, losses[round] ?? 0, { hand: { worth: 6, usual: 6 }, ...more }));
const choice = (nth: number): number => example.decisions.flatMap(({ legal }, index) => (legal.length > 1 ? [index] : []))[nth]!;

describe("the verdict of a game", () => {
  it("counts what was lost in the bids and in the tiles, and what cost the most", () => {
    const verdict = viewOf(example, bidsLosing({ 3: 8 }), [foundMove(example, choice(0), { before: 0.1, after: 2.1 })]);
    expect(verdict).toMatchObject({ inBids: 8, inTiles: 20, lost: 28, summary: "tiles", worst: { choice: { kind: "move", index: choice(0) }, loss: 20 } });
  });

  it("does not count a good choice as a loss, nor call it a fault", () => {
    const verdict = viewOf(example, bidsLosing({ 3: 1.5, 4: 1.4 }, {}).map((one) => (one.loss > 0 ? { ...one, grade: "good" as const } : one)));
    expect(verdict).toMatchObject({ lost: 0, summary: "clean", nearly: 3, worst: null, good: 7, choices: 7 });
    expect(verdict.rounds.every(({ lost }) => lost === 0)).toBe(true);
  });

  it("says that all was the best only when all was", () => {
    expect(viewOf(example, bidsLosing({})).summary).toBe("perfect");
  });

  it.each([
    [{ 1: 9, 2: 9 }, 0, "bids"],
    [{ 1: 9 }, 0.9, "both"],
    [{ 1: 3 }, 1.2, "tiles"]
  ] as const)("sums up where it was lost: %j and %s", (losses, inTiles, summary) => {
    expect(viewOf(example, bidsLosing(losses), [foundMove(example, choice(0), { before: 0, after: inTiles })]).summary).toBe(summary);
  });

  it("tells weak tiles from weak play", () => {
    const weak = { hand: { worth: -4, usual: 6 } };
    expect(viewOf(example, bidsLosing({ 1: 9 }, weak))).toMatchObject({ summary: "weakTiles", tiles: "weak", tilesBy: 10 });
    // Much was lost by the play too: that comes first.
    expect(viewOf(example, bidsLosing({ 1: 40, 2: 40 }, weak))).toMatchObject({ summary: "bids", tiles: "weak" });
    expect(viewOf(example, bidsLosing({}, { hand: { worth: 9.2, usual: 6 } }))).toMatchObject({ tiles: "strong", tilesBy: 3 });
    expect(viewOf(example, bidsLosing({}, { hand: { worth: 8, usual: 6 } })).tiles).toBe("usual");
  });

  it("knows a game whose bids were not written down from one in which the clock made them", () => {
    const notOwn = bidsLosing({}, { grade: null });
    expect(viewOf(example, notOwn).areBidsKnown).toBe(true);
    const { playedRounds: _none, ...older } = example;
    expect(viewOf(older, notOwn).areBidsKnown).toBe(false);
    // The tiles are not said to have cost more than bids that nobody looked at, nor that all was the best.
    expect(viewOf(older, notOwn).summary).toBe("tilesOnly");
    expect(viewOf(older, notOwn, [foundMove(older, choice(0), { before: 0, after: 1 })]).summary).toBe("tilesOnly");
  });

  it("puts the rounds that cost the most first, and those that cost the same in order", () => {
    const { rounds } = viewOf(example, bidsLosing({ 2: 4, 5: 9, 6: 4 }));
    expect(worstFirst(rounds)).toEqual([5, 2, 6, 1, 3, 4, 7]);
  });
});

describe("a round, trick by trick", () => {
  const [round] = analyseGame(example, { bids: [], moves: [] }).rounds;

  it("has seven tricks of four tiles, who took each, and the player's choice in it", () => {
    const tricks = tricksOf(example, round!);
    expect(tricks.map(({ trick, plays }) => [trick, plays.length])).toEqual([1, 2, 3, 4, 5, 6, 7].map((trick) => [trick, 4]));
    expect(tricks.filter(({ winner }) => winner === example.seat)).toHaveLength(round!.end!.taken);
    expect(tricks.map(({ own }) => own?.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(tricks.at(-1)!.own!.isForced).toBe(true);
  });

  it("tells as much of a round whose end was not written down as the player's own moves hold", () => {
    const { playedRounds: _none, ...older } = example;
    const tricks = tricksOf(older, analyseGame(older, { bids: [], moves: [] }).rounds[0]!);
    expect(tricks).toHaveLength(7);
    expect(tricks[5]!.plays).toHaveLength(4);
    expect(tricks[6]!.plays.at(-1)!.seat).toBe(example.seat);
  });

  it("shows a trick in which somebody else played for the player, with nothing of theirs in it", () => {
    const gone = { ...example, decisions: example.decisions.filter((_one, index) => index !== 2) };
    const tricks = tricksOf(gone, analyseGame(gone, { bids: [], moves: [] }).rounds[0]!);
    expect(tricks[2]).toMatchObject({ trick: 3, own: null });
    expect(tricks[2]!.plays).toHaveLength(4);
  });

  it("names the four in the order they bid: who leads the first trick is the last", () => {
    // Seat 2 leads the first round, with the bids 0 3 2 2; the player at seat 0 bids second.
    expect(biddingOrder(round!, example.seat)).toEqual([
      { seat: 3, bid: 2, leads: false },
      { seat: 0, bid: 0, leads: false },
      { seat: 1, bid: null, leads: false },
      { seat: 2, bid: null, leads: true }
    ]);
  });
});

const TRICK: Position = { why: "", lead: 1, bids: "0223", hand: "55 25 23 24 34 02 03", plays: "355 45 05 55", revealed: "1:366" };
const last = (position: Position, seat = 0): readonly [MatchReview, number] => {
  const review = reviewOf(position, { seat });
  return [review, review.decisions.length - 1];
};

describe("the table as the player saw it", () => {
  it("is what each had bid and taken, what the trick asked for, and which tiles lay open", () => {
    const table = tableOf(...last(TRICK));
    expect(table).toMatchObject({ asked: 5, own: { bid: 0, taken: 0 }, aim: "any" });
    expect(table.others.map(({ seat, bid, taken }) => [seat, bid, taken])).toEqual([[1, 2, 0], [2, 2, 0], [3, 3, 0]]);
    expect(table.others.map(({ revealed }) => revealed)).toEqual([[], [], [{ side1: 6, side2: 6 }]]);
    expect(table.others.map(({ opened }) => opened)).toEqual([[], [], []]);
    expect(tableOf(...last(TRICK, 2)).others.map(({ seat }) => seat)).toEqual([3, 0, 1]);
  });

  it("tells the tiles the player's team had opened with Crystal Eye from those everybody saw, round by round", () => {
    const [review, index] = last({ ...TRICK, revealed: "1:366 1:234" });
    const eyeTiles = [{ seat: 2, tile: { side1: 3, side2: 4 }, after: 1 }];
    const other = { ...review.playedRounds![0]!, round: 2, eyeTiles: [{ seat: 3, tile: { side1: 6, side2: 6 }, after: 1 }] };
    const table = tableOf({ ...review, playedRounds: [{ ...review.playedRounds![0]!, eyeTiles }, other] }, index);
    expect(table.others.map(({ seat, revealed, opened }) => [seat, revealed, opened])).toEqual([[1, [], []], [2, [], [{ side1: 3, side2: 4 }]], [3, [{ side1: 6, side2: 6 }], []]]);
  });

  it("says that a trump was asked for, and nothing where the player led", () => {
    expect(tableOf(...last({ why: "", lead: 1, bids: "1311", hand: "11 01 23 24 34 02 25", plays: "00 12 13 11" })).asked).toBe("trump");
    expect(tableOf(...last(OBVIOUS_MISTAKES.find(({ kind }) => kind === "aceNotLed")!)).asked).toBeNull();
  });

  it.each([
    ["needs one trick, last to play", "needs"],
    ["needs none and leads a double", "none"],
    // Two bid, both trumps played and lost, and the tricks run out: see the bid of 7 below.
  ])("knows what the player was after: %s", (why, aim) => {
    expect(tableOf(...last(OBVIOUS_MISTAKES.find((one) => one.why.startsWith(why))!)).aim).toBe(aim);
  });

  it("knows that a bid that is passed or can no longer be made asks for every trick there is, but for a lost bid of 7", () => {
    const [review, index] = last(TRICK);
    const at = (bid: number, taken: number) => {
      const one = review.decisions[index]!;
      return tableOf({ ...review, decisions: [{ ...one, bids: [bid, 2, 2, 3], tricksWon: [taken, 0, 0, 0], trick: 5 }] }, 0).aim;
    };
    expect([at(1, 2), at(5, 1), at(4, 1), at(2, 2)]).toEqual(["any", "any", "needs", "none"]);
    expect([at(7, 4), at(7, 3)]).toEqual(["needs", "worthless"]);
  });

  it("lays a number of each kind under every tile that may be played, and none under the others", () => {
    const [review, index] = last(TRICK);
    const { legal } = review.decisions[index]!;
    const hand = handOf(review, foundMove(review, index, { before: 0.2, after: 0.8 }), index);
    expect(hand).toHaveLength(7);
    expect(hand.filter(({ choices }) => choices.length > 0)).toHaveLength(legal.length);
    expect(hand.flatMap(({ choices }) => choices).filter(({ isPlayed }) => isPlayed)).toHaveLength(1);
    expect(hand.flatMap(({ choices }) => choices).filter(({ isBest }) => isBest)).toHaveLength(1);
  });

  it("tells of a tile that can be called by two numbers only the better one, and the one that was played", () => {
    const [review, index] = last(OBVIOUS_MISTAKES.find(({ why }) => why.includes("0-6 by the wrong number"))!);
    const { legal } = review.decisions[index]!;
    const best = legal.findIndex(({ tile, declaredNumber }) => tile.side1 + tile.side2 === 6 && declaredNumber === 0);
    const played = legal.findIndex(({ tile, declaredNumber }) => tile.side1 + tile.side2 === 6 && declaredNumber === 6);
    const options = legal.map((_one, nth) => ({ points: nth === best ? 40 : 10, ahead: nth === best ? 40 : 10, makesBid: 0.5, takesTrick: 0.5 }));
    const hand = handOf(review, foundMove(review, index, { options, best, played, loss: 30, grade: "mistake" }), index);
    const both = hand.find(({ tile }) => tile.side1 + tile.side2 === 6 && Math.min(tile.side1, tile.side2) === 0)!;
    expect(both.choices.map(({ number, isPlayed, isBest }) => [number, isPlayed, isBest])).toEqual([[0, false, true], [6, true, false]]);
    expect(hand.filter((one) => one !== both).every(({ choices }) => choices.length === 1)).toBe(true);
  });
});
