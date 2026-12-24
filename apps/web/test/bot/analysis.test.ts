import { bidPlayedWell, dealsKnowingBids, differenceThatLasts, drawBid, lookAtBids, playOnFor, type Outlook } from "@domino-poker/ai";
import { applyBid, applyMove, createGameState, createPlayerView, currentTrickSeat, legalMoves, mulberry32, popcount, sameMove, tileIndex, tileMask, TRUMP_MASK, type GameState, type PlayerView, type SeatTuple } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

const hand = (tiles: string): number => tileMask(tiles.split(" ").map((tile) => tileIndex(Number(tile[0]), Number(tile[1]))));
/** Seat 0 has the highest trumps, seat 1 the others, 2 and 3 none. */
const HANDS: SeatTuple<number> = [hand("00 11 16 15 23 24 25"), hand("14 13 12 01 66 56 46"), hand("26 36 55 45 35 05 44"), hand("34 04 33 03 22 02 06")];

function bidding(bids: SeatTuple<number>): GameState {
  return ([0, 1, 2, 3] as const).reduce((state, seat) => applyBid(state, seat, bids[seat]), createGameState(HANDS, 0));
}
const beforeBids = (bids: SeatTuple<number>): PlayerView => ({ ...createPlayerView(createGameState(HANDS, 0), 2), bids });

describe("the bids of who has yet to bid", () => {
  it("go with the hand: four high trumps bid more than none, and never outside 0 to 7", () => {
    const rng = mulberry32(1);
    const mean = (seat: 0 | 3): number => {
      const bids = Array.from({ length: 300 }, () => drawBid(HANDS[seat], seat, 1, rng));
      expect(bids.every((bid) => Number.isInteger(bid) && bid >= 0 && bid <= 7)).toBe(true);
      return bids.reduce((sum, bid) => sum + bid, 0) / 300;
    };
    expect(mean(0)).toBeGreaterThan(3);
    expect(mean(3)).toBeLessThan(1);
  });

  it("tell of the hands dealt: who bid 5 is dealt more trumps than who bid 0 or has not bid", () => {
    const rng = mulberry32(1);
    const deal = dealsKnowingBids(beforeBids([-1, 5, -1, 0]), rng);
    const trumps = [0, 0, 0, 0];
    for (let nth = 0; nth < 500; nth += 1) deal(rng).forEach((tiles, seat) => (trumps[seat]! += popcount(tiles & TRUMP_MASK) / 500));
    expect(trumps[1]!).toBeGreaterThan(trumps[0]! + 1);
    expect(trumps[0]!).toBeGreaterThan(trumps[3]! + 0.5);
  });
});

describe("who plays on where the tree ends", () => {
  it("plays by the rules, whole rounds of them", () => {
    for (let nth = 0; nth < 50; nth += 1) {
      const rng = mulberry32(nth);
      const playOn = playOnFor((nth % 4) as 0 | 1 | 2 | 3);
      let state = bidding([3, 2, 1, 0]);
      while (state.phase === "PLAYING") {
        const move = playOn(state, rng);
        expect(legalMoves(state.hands[currentTrickSeat(state.trick)], state.trick).some((legal) => sameMove(legal, move))).toBe(true);
        state = applyMove(state, move);
      }
    }
  });

  it("takes a trick for the player with a bid of 0, to whom it is worth 5, and leaves it for a bot with that bid", () => {
    // Seat 3 is the last to play to a 2: 2-2 takes the trick, 0-2 does not.
    const hands: SeatTuple<number> = [hand("23 00 11 16 15 14 13"), hand("24 46 66 56 12 01 36"), hand("26 25 55 45 35 05 44"), hand("22 02 34 04 33 03 06")];
    const start = ([0, 1, 2, 3] as const).reduce((state, seat) => applyBid(state, seat, [4, 1, 1, 0][seat]!), createGameState(hands, 0));
    const last = [[2, 3, 2], [2, 4, -1], [2, 6, -1]].reduce((state, [a, b, calledPip]) => applyMove(state, { tile: tileIndex(a!, b!), calledPip: calledPip! }), start);
    const taken = (player: 0 | 3): number => {
      const [rng, playOn] = [mulberry32(1), playOnFor(player)];
      return Array.from({ length: 200 }, () => playOn(last, rng)).filter(({ tile }) => tile === tileIndex(2, 2)).length / 200;
    };
    expect(taken(3)).toBeGreaterThan(0.8);
    expect(taken(0)).toBeLessThan(0.3);
  });
});

describe("what the playouts told, put right", () => {
  const told = (makes: number, points: number): Outlook => ({ points, ahead: points - 6, makes: [makes, 0.5, 0.5, 0.5], winner: [0.25, 0.25, 0.25, 0.25], holds: [] });

  it("makes a bid of 2 or more likelier, and worth as much more as it is made more often", () => {
    // Made half of the time for 30 points, missed for 0 on average.
    const { makes, points, ahead } = bidPlayedWell(told(0.5, 15), 2, 0);
    expect(makes[0]).toBeGreaterThan(0.55);
    expect(makes[0]).toBeLessThan(0.75);
    expect(makes.slice(1)).toEqual([0.5, 0.5, 0.5]);
    expect(points).toBeCloseTo(30 * makes[0]);
    expect(ahead).toBeLessThan(points - 6);
  });

  it("leaves what is certain nearly so, and what never happens", () => {
    expect(bidPlayedWell(told(1, 30), 2, 0).makes[0]).toBeGreaterThan(0.98);
    expect(bidPlayedWell(told(0, -10), 2, 0).makes[0]).toBeLessThan(0.02);
  });
});

it("a part of the difference between two tiles is made up for later by who still needs tricks, and by nobody else", () => {
  const view = (bid: number, taken: number, tricks: number): PlayerView => ({
    ...createPlayerView(bidding([bid, 2, 1, 0]), 0),
    taken: [taken, 0, 0, 0],
    history: Array.from({ length: 4 * tricks }, () => ({ seat: 1, move: { tile: 0, calledPip: -1 }, trickNo: 0, posInTrick: 0 }))
  });
  const needs = differenceThatLasts(view(2, 1, 3));
  expect(needs).toBeGreaterThan(0.5);
  expect(needs).toBeLessThan(1);
  for (const [bid, taken, tricks] of [[0, 0, 0], [2, 2, 4], [2, 3, 4], [4, 0, 5]] as const) expect(differenceThatLasts(view(bid, taken, tricks))).toBe(1);
});

it("every bid is looked at in the same deals, and the same again from the same seed", () => {
  const view = beforeBids([-1, 2, -1, 0]);
  const look = () => lookAtBids(view, mulberry32(4), { playouts: 40 });
  expect(look()).toHaveLength(8);
  expect(look()).toEqual(look());
});
