import { chooseMove, evaluateMoves, inferConstraints, IsmctsSearcher, sampleDeal, seatInclusionReward, type RewardFn } from "@domino-poker/ai";
import { applyBid, applyMove, createGameState, createPlayerView, currentTrickSeat, legalMoves, moveKey, mulberry32, tileBit, tileIndex, tileMask, type Seat } from "@domino-poker/engine";
import { describe, expect, it } from "vitest";

const SEATS: readonly Seat[] = [0, 1, 2, 3];

/** What `seat` sees as it leads the first trick: every hand has several moves then. */
function leadOf(seat: Seat) {
  const hands = [0, 1, 2, 3].map((first) => tileMask([0, 1, 2, 3, 4, 5, 6].map((nth) => first + nth * 4))) as [number, number, number, number];
  let state = createGameState(hands, seat);
  for (let turn = 0; turn < 4; turn += 1) state = applyBid(state, ((seat + turn) & 3) as Seat, 2);
  return createPlayerView(state, seat);
}

/** A gain that tells the seats apart. */
const bySeat: RewardFn = (_state, out) => SEATS.forEach((seat) => (out[seat] = (seat + 1) / 10));

describe("what a move is worth", () => {
  it.each(SEATS)("is what the player at seat %i gains by it, not another one", (seat) => {
    const view = leadOf(seat);
    const searcher = new IsmctsSearcher(mulberry32(1), { reward: bySeat });
    searcher.sync(view);
    searcher.iterate(100);
    const told = [
      chooseMove(view, mulberry32(1), { iterations: 100, reward: bySeat }).stats.evaluations,
      searcher.rootVisits(),
      evaluateMoves(view, mulberry32(1), { iterations: 10, reward: bySeat })
    ];
    for (const evaluations of told) {
      expect(evaluations.length).toBeGreaterThan(1);
      for (const { reward } of evaluations) expect(reward).toBeCloseTo((seat + 1) / 10);
    }
  });

  it("is told for every move there is, each looked at as often as the next, and for chosen ones alone", () => {
    const view = leadOf(2);
    const legal = legalMoves(view.hand, view.trick);
    const all = evaluateMoves(view, mulberry32(1), { iterations: 25, rewardKind: "inclusion" });
    expect(all.map(({ move }) => moveKey(move))).toEqual(legal.map(moveKey));
    expect(all.every(({ visits }) => visits === 25)).toBe(true);
    const chosen = evaluateMoves(view, mulberry32(1), { iterations: 25, rewardKind: "inclusion", moves: legal.slice(1, 3) });
    expect(chosen.map(({ move }) => moveKey(move))).toEqual(legal.slice(1, 3).map(moveKey));
  });

  it("is the same again from the same seed", () => {
    const look = (seed: number) => evaluateMoves(leadOf(1), mulberry32(seed), { iterations: 50, rewardKind: "inclusion" });
    expect(look(7)).toEqual(look(7));
    expect(look(7)).not.toEqual(look(8));
  });
});

describe("a tile that lies face up in another hand", () => {
  const view = leadOf(0);
  const tile = tileIndex(0, 2);

  it("is dealt to that hand and to no other, every time", () => {
    const rng = mulberry32(3);
    const constraints = inferConstraints(view, [{ seat: 3, tile }]);
    const holders = new Set<number>();
    for (let deal = 0; deal < 200; deal += 1) {
      const { hands } = sampleDeal(constraints, rng);
      SEATS.filter((seat) => (hands[seat] & tileBit(tile)) !== 0).forEach((seat) => holders.add(seat));
    }
    expect([...holders]).toEqual([3]);
  });

  it("changes nothing when it is the player's own, or none is face up", () => {
    const own = legalMoves(view.hand, view.trick)[0]!.tile;
    expect(inferConstraints(view, [{ seat: 0, tile: own }])).toEqual(inferConstraints(view));
    expect(inferConstraints(view, [])).toEqual(inferConstraints(view));
  });
});

it("a move that ends the last trick is worth exactly what it brings", () => {
  // Everyone plays the first move they have, until one tile is left in the whole game.
  let state = createGameState([0, 1, 2, 3].map((first) => tileMask([0, 1, 2, 3, 4, 5, 6].map((nth) => first + nth * 4))) as [number, number, number, number], 0);
  for (const seat of SEATS) state = applyBid(state, seat, 2);
  while (state.history.length < 27) state = applyMove(state, legalMoves(state.hands[currentTrickSeat(state.trick)], state.trick)[0]!);
  const seat = currentTrickSeat(state.trick);
  const view = createPlayerView(state, seat);
  const [last] = legalMoves(view.hand, view.trick);
  const after = applyMove(state, last!);
  expect(evaluateMoves(view, mulberry32(1), { iterations: 5, rewardKind: "inclusion" })).toEqual([{ move: last, visits: 5, reward: seatInclusionReward(after.taken[seat], 2) }]);
});
