import { adviseMove, createAdviceReward, createBehaviorReward, dealsLikeTheBids, seatInclusionReward } from "@domino-poker/ai";
import { createGameState, getTile, mulberry32, popcount, tileBit, tileIndex, tileMask, TRUMP_MASK, type PlayerView } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

import { viewOf } from "../../lib/review/reviewEngine";
import { OBVIOUS_MISTAKES, reviewOf, type Position } from "../review/obviousMistakes";

/** The position in front of the last of its tiles. */
const before = (position: Position): PlayerView => viewOf(reviewOf(position).decisions.at(-1)!, 0);

/** A tenth of the thought the player's own advice gets: these are clear enough. */
function advised(position: Position): string {
  const { tile, calledPip } = adviseMove(before(position), mulberry32(7), { iterations: 5000 });
  const { a, b } = getTile(tile);
  return `${a}${b}${calledPip === -1 || a === b ? "" : calledPip}`;
}

/** All eight trumps are out, and the player to the left has taken both tricks and leads. */
const TRUMPS_GONE = "00 12 13 01  11 14 15 16";
/** The player to the left has taken the first five tricks. 3-3 takes the sixth, 0-3 does not. */
const TWO_TRICKS_LEFT: Position = { why: "", lead: 1, bids: "", hand: "01 16 25 36 04 33 03", plays: `${TRUMPS_GONE}  55 45 35 25  66 56 46 36  44 34 24 04  233 22 02 03` };

/** `right`: any of them. */
const POSITIONS: readonly (Position & { readonly right: readonly string[] })[] = [
  { why: "bid 0, few bid: a sure trick on the table is taken", lead: 1, bids: "0222", hand: "55 25 23 24 34 02 03", plays: "355 45 05 25", right: ["55"] },
  { why: "bid 0: the best tile is kept while a small one can go", lead: 1, bids: "0311", hand: "01 16 55 25 02 03 23", plays: `${TRUMPS_GONE}  44 24 34 55`, right: ["25", "02", "03", "23"] },
  { why: "the bid is passed: a sure trick is worth taking", lead: 0, bids: "1221", hand: "00 11 44 02 23 25 03", plays: "00 12 13 14  11 01 15 16  022", right: ["44"] },
  { why: "the bid of 6 is met: one more trick would cost most of it", lead: 0, bids: "6001", hand: "00 11 55 66 44 33 06", plays: "00 12 13 14  11 01 15 16  55 45 35 25  66 56 46 36  44 34 24 04  33 23 03 05  060", right: ["066"] },
  { ...TWO_TRICKS_LEFT, why: "own bid lost, the leader needs one more: it is taken away", bids: "7600", right: ["33"] },
  { ...TWO_TRICKS_LEFT, why: "own bid lost, the leader has all they bid: they are left with one too many", bids: "7500", right: ["03"] },
  { why: "needs two, the last to play: takes with the cheapest tile that wins", lead: 1, bids: "2221", hand: "00 12 23 24 34 02 03", plays: "355 45 05 00", right: ["12"] },
  { why: "needs one, a stronger trump is out: the weakest trump goes under it", lead: 1, bids: "1311", hand: "11 01 23 24 34 02 25", plays: "00 12 13 11", right: ["01"] }
];

describe("what The Sage advises", () => {
  it.each(POSITIONS)("$why", (position) => {
    expect(position.right).toContain(advised(position));
  });

  it.each(OBVIOUS_MISTAKES)("not what is plainly wrong: $why", (position) => {
    expect(position.better).toContain(advised(position));
  });
});

describe("what The Sage reckons with", () => {
  const view: PlayerView = { ...before(POSITIONS[0]!), bids: [0, 5, 0, 1] };

  it("a bid tells of the hand: who bid 5 is dealt more trumps than who bid 0", () => {
    const rng = mulberry32(1);
    const deal = dealsLikeTheBids(view, rng);
    const trumps = [0, 0, 0, 0];
    for (let nth = 0; nth < 500; nth += 1) deal(rng).forEach((hand, seat) => (trumps[seat]! += popcount(hand & TRUMP_MASK)));
    expect(trumps[1]! / 500).toBeGreaterThan(trumps[2]! / 500 + 1);
  });

  it("a tile that lies face up is where it lies", () => {
    const rng = mulberry32(1);
    const tile = tileIndex(0, 0);
    const deal = dealsLikeTheBids(view, rng, [{ seat: 2, tile }]);
    for (let nth = 0; nth < 100; nth += 1) expect(deal(rng)[2] & tileBit(tile)).not.toBe(0);
  });

  it("who hunts the player is taken to do so, and the others to play for their bids", () => {
    const hunter = { objective: "denyHuman", targetSeat: 0 } as const;
    const hands = [0, 7, 14, 21].map((first) => tileMask([0, 1, 2, 3, 4, 5, 6].map((nth) => first + nth))) as [number, number, number, number];
    const end = { ...createGameState(hands, 0), bids: view.bids, taken: [0, 3, 3, 1] as [number, number, number, number] };
    const [told, hunting] = [new Float64Array(4), new Float64Array(4)];
    createAdviceReward(view, [undefined, undefined, hunter])(end, told);
    createBehaviorReward({ ...hunter, botSeat: 2 })(end, hunting);
    expect([...told].slice(1)).toEqual([seatInclusionReward(3, 5), hunting[2], seatInclusionReward(1, 1)]);
  });
});
