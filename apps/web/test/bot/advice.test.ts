import { adviseMove, dealsLikeTheBids } from "@domino-poker/ai";
import { getTile, mulberry32, popcount, tileBit, tileIndex, TRUMP_MASK, type PlayerView } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

import { seedFor } from "../../lib/bot/playerView";
import { viewOf } from "../../lib/review/reviewEngine";
import { OBVIOUS_MISTAKES, reviewOf, type Position } from "../review/obviousMistakes";

/** The position in front of the last of its tiles. */
const before = (position: Position): PlayerView => viewOf(reviewOf(position).decisions.at(-1)!, 0);

/** A tenth of the thought the player's own advice gets: these are clear enough. */
function advised(position: Position, seed = 7, iterations = 5000): string {
  const { tile, calledPip } = adviseMove(before(position), mulberry32(seed), { iterations });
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

/** The average points of the two tiles hardly differ, so the search alone names now one and now the other. */
const EQUALS: readonly (Position & { readonly right: string })[] = [
  { why: "bid 0: 4-5 takes the trick as well, so 5-5 is not spent on it", lead: 1, bids: "0501", hand: "01 36 44 45 46 55 24", plays: "355 25 05 55", right: "45" },
  { why: "the bid is made: 5-5 goes under the trick rather than 2-5", lead: 1, bids: "1330", hand: "00 05 14 25 26 46 55", plays: "366 06 56 26  030 05 01 13  333 23 14 16  15 11 04 00  466 66 44 35  244 45 34 25", right: "55" }
];

describe("of two tiles worth the same The Sage advises", () => {
  // With all the thought a player's own advice gets. Once in a while the search gives a tile up
  // after a few unlucky looks, and then nobody knows that it is worth the same.
  it.each(EQUALS)("$why", { timeout: 60_000 }, (position) => {
    const seeds = Array.from({ length: 20 }, (_none, nth) => nth + 1);
    expect(seeds.filter((seed) => advised(position, seed, 50_000) === position.right).length).toBeGreaterThanOrEqual(19);
  });

  it("in that very game, with the chance the game itself takes", () => {
    const [{ right, ...position }] = EQUALS as [(typeof EQUALS)[number]];
    expect(advised(position, seedFor(before(position)), 50_000)).toBe(right);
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
});
