import { matchReviewSchema, type MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { exampleReview } from "../src/exampleReview.ts";
import { unpackReview, type PackedReview } from "../src/packedReview.ts";
import { EFFORT, judgeBid, judgeMove } from "../src/reviewEngine.ts";

/** Less thought than a player's own game gets: these are clear enough. */
const LIGHT = { ...EFFORT, quick: 600, tile: 1500, bid: 1500 };
const FAULT = expect.stringMatching(/inaccurate|mistake/u);

type Round = PackedReview["rounds"][number];
/** Together they end with -15, 90, 45 and 75 points: the third is 60 ahead of the player. */
const BEHIND: readonly Round[] = [
  { lead: 2, bids: "0322", hand: "22232425261213", plays: "01 16 12 11 14 00 35 13 454 34 24 04 464 55 23 15 666 02 36 26 066 03 56 22 333 25 05 44" },
  { lead: 1, bids: "3313", hand: "03044546555623", plays: "252 22 02 23 444 11 45 24 666 56 26 36 066 46 13 05 14 34 00 03 01 04 15 33 16 35 12 55" }
];
/** 4 brings the most points, and 5 is made less often. */
const STRONG = (bid: number): Round => ({ lead: 3, bids: `${bid}010`, hand: "15162204050611", plays: "14 11 12 00 363 03 15 13 16 46 26 01 066 56 44 24 454 34 25 04 555 35 02 05 666 33 23 22" });
/** 2 brings the most points. */
const WEAK = (bid: number): Round => ({ lead: 1, bids: `${bid}105`, hand: "03040506660001", plays: "333 36 12 03 022 00 26 23 055 55 35 11 13 01 46 22 14 04 34 24 15 06 45 25 16 66 56 44" });

interface Game {
  /** How many rounds come after those that were played. */
  readonly after: number;
  readonly matchId?: string;
}
const gameOf = (rounds: readonly Round[], { after, matchId = "last-rounds" }: Game): MatchReview =>
  matchReviewSchema.parse({ ...(unpackReview({ matchId, seat: 0, names: ["A", "B", "C", "D"], rounds: [...rounds] }) as MatchReview), rounds: rounds.length + after });
/** What is found in the bid of the last of these rounds. */
const bidIn = (rounds: readonly Round[], game: Game) => judgeBid(gameOf(rounds, game), rounds.length, "deep", LIGHT);

describe("a bid in the last two rounds", () => {
  it("that costs points and is the only way to a better place is no fault", () => {
    const rounds = [...BEHIND, STRONG(5)];
    expect(bidIn(rounds, { after: 2 })).toMatchObject({ best: 4, grade: FAULT });
    for (const after of [1, 0]) expect(bidIn(rounds, { after }), `${after} to come`).toMatchObject({ bid: 5, best: 5, loss: 0, grade: "best", reasons: [] });
  });

  it("costs what the best one for the place brings more, which is less than the best in points does", () => {
    const [byPoints, byPlace] = [2, 0].map((after) => bidIn([...BEHIND, WEAK(7)], { after })) as [ReturnType<typeof bidIn>, ReturnType<typeof bidIn>];
    expect(byPoints.best).toBe(2);
    // Only 60 points and more pass the third.
    expect(byPlace.best).toBe(4);
    expect(byPlace.grade).toBe("mistake");
    expect(byPlace.loss).toBeCloseTo(byPlace.options[4]!.ahead - byPlace.options[7]!.ahead, 0);
    expect(byPlace.loss).toBeLessThan(byPoints.loss - 10);
    // The numbers of the bids themselves, and what the tiles were worth, are the same.
    expect(byPlace.options).toEqual(byPoints.options);
    expect(byPlace.hand).toEqual(byPoints.hand);
  });

  it("is no fault where the best one for the place brings fewer points: a loss is never below 0", () => {
    // All are level. With 1 the player is first more often than with 2, which brings more.
    const found = bidIn([WEAK(2)], { after: 0 });
    expect(found).toMatchObject({ bid: 2, best: 2, loss: 0, grade: "best" });
  });

  it("is no fault where no bid changes the place, whatever it costs", () => {
    const far = [...BEHIND, ...BEHIND, WEAK(1)];
    expect(bidIn(far, { after: 2 })).toMatchObject({ best: 2, grade: FAULT });
    expect(bidIn(far, { after: 0 })).toMatchObject({ best: 1, loss: 0, grade: "best" });
  });
});

describe("the points are what counts, as in every earlier round,", () => {
  const rounds = [...BEHIND, STRONG(5)];

  it("in a game of the league", () => {
    // As the server names them, and as a page does.
    for (const matchId of ["league:20261230", "league:20261230:key-1"]) expect(bidIn(rounds, { after: 0, matchId })).toEqual(bidIn(rounds, { after: 2, matchId }));
  });

  it("where a round before was not written down whole", () => {
    const whole = gameOf(rounds, { after: 0 });
    const [first, ...others] = whole.playedRounds!;
    const cut = { ...whole, playedRounds: [{ ...first!, plays: first!.plays.slice(0, 27) }, ...others] };
    const withoutTiles = { ...whole, decisions: whole.decisions.filter(({ round }) => round !== 1) };
    const byPoints = bidIn(rounds, { after: 2 });
    for (const review of [cut, withoutTiles]) expect(judgeBid(review, 3, "deep", LIGHT)).toEqual(byPoints);
  });
});

describe("a tile", () => {
  const example = exampleReview();
  /** In the last round, with 80 points to make up for the third place. */
  const LATE = 46;

  it("is judged by the place in the same way", () => {
    expect(judgeMove({ ...example, rounds: 9 }, LATE, "deep", LIGHT)).toMatchObject({ grade: "mistake" });
    const found = judgeMove(example, LATE, "deep", LIGHT);
    expect(found).toMatchObject({ loss: 0, grade: "best", reasons: [] });
    expect(found.best).toBe(found.played);
  });

  it("is found the same whether or not a tile the clock chose before it is among the decisions", () => {
    const { index, ...found } = judgeMove(example, LATE, "deep", LIGHT);
    const fewer = { ...example, decisions: example.decisions.filter((_one, nth) => nth !== 1) };
    expect(judgeMove(fewer, index - 1, "deep", LIGHT)).toEqual({ index: index - 1, ...found });
  });
});
