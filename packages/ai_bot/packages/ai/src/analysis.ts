// What a position is worth with good play from there on, for each way to go on from it: each tile, or
// each bid. A search for the best move soon leaves the others alone, so what it knows of them is too
// poor to compare. Here each is played out equally often and in the very same deals, so a difference
// between two of them is not the luck of the deal; and one comes out the same whatever others it is
// looked at with.

import type { Move, PlayerView, Rng, Seat, SeatTuple } from "@domino-poker/engine";
import { legalMoves, mulberry32, score, tileBit } from "@domino-poker/engine";
import { createAdviceReward, dealsLikeTheBids } from "./advisor.js";
import { dealsKnowingBids, drawBid } from "./bidders.js";
import type { RevealedTile } from "./inference.js";
import { buildSearchState, PlayoutTree, stepForward, type SearchState } from "./ismcts.js";
import { playOnFor } from "./policy.js";
import { bidPlayedWell } from "./skill.js";
import { placeAfter, type Standing } from "./standing.js";

// Averages over the playouts of one way to go on.
export type Outlook = {
  // What the round brings the player.
  points: number;
  // The same beside the mean of the others: what a player is after.
  ahead: number;
  // How often each seat makes its bid, and how often each takes the trick at hand; by seat, 0 to 1.
  makes: SeatTuple<number>;
  winner: SeatTuple<number>;
  // How often each of the player's tiles takes a trick, in the order of their numbers (`maskToTiles`).
  holds: number[];
  // The place the game ends with, 1 to 4: only where a standing was given.
  place?: number;
};

// As the playouts tell of a bid. The place, too, of those in which it is made; of none, where it never is.
export type ToldOfBid = Outlook & { placeWhenMade?: number };

// The first of the playouts only teach the tree; those it is judged by follow, with hardly a try of
// what it found to be worse. Without this a position counts as poorer the more there is to do wrong.
const LEARNING = 0.5;
const CURIOSITY_AFTER = 0.1;

export type LookOptions = {
  // For each move or bid.
  playouts: number;
  // Tiles of other hands that the player knows.
  revealed?: readonly RevealedTile[];
  // Asks for the place as well. Everything else comes out the same with it and without.
  standing?: Standing | undefined;
};

export function lookAtMoves(view: PlayerView, rng: Rng, options: LookOptions & { moves?: readonly Move[] }): Outlook[] {
  const deal = dealsLikeTheBids(view, rng, options.revealed);
  const reward = createAdviceReward(view);
  const playOn = playOnFor(view.seat);
  const chance = oneChance(rng);
  const branches = (options.moves ?? legalMoves(view.hand, view.trick)).map((move) => ({ move, tree: new PlayoutTree(chance(), reward, playOn), tally: new Tally(view, options.standing) }));
  judge(options.playouts, (curiosity, counts) => {
    const hands = deal(rng);
    for (const { move, tree, tally } of branches) {
      const state = buildSearchState(view, hands);
      stepForward(state, move);
      tree.play(state, curiosity);
      if (counts) tally.add(state);
    }
  });
  return branches.map(({ tally }) => tally.outlook());
}

const BIDS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

// `view`: as the player was to bid, with -1 for who had not bid yet. By bid, 0 to 7.
export function lookAtBids(view: PlayerView, rng: Rng, options: LookOptions): Outlook[] {
  return playOutBids(view, rng, options).map((told, bid) => bidPlayedWell(told, bid, view.seat));
}

// The same as the playouts tell it, which are played less well than a good player plays.
export function playOutBids(view: PlayerView, rng: Rng, { playouts, revealed, standing }: LookOptions): ToldOfBid[] {
  const deal = dealsKnowingBids(view, rng, revealed);
  const playOn = playOnFor(view.seat);
  const chance = oneChance(rng);
  const branches = BIDS.map((bid) => {
    const bids = view.bids.map((known, seat) => (seat === view.seat ? bid : known)) as SeatTuple<number>;
    return { view: { ...view, bids }, luck: chance(), reward: createAdviceReward({ ...view, bids }), trees: new Map<string, PlayoutTree>(), tally: new Tally(view, standing) };
  });
  judge(playouts, (curiosity, counts) => {
    const hands = deal(rng);
    const later = view.bids.map((known, seat) => (known === -1 && seat !== view.seat ? drawBid(hands[seat as Seat], seat as Seat, view.firstSeat, rng) : known));
    for (const { view: own, luck, reward, trees, tally } of branches) {
      const bids = own.bids.map((bid, seat) => (bid === -1 ? later[seat] : bid)) as SeatTuple<number>;
      // The bids are known to all before the first tile, so each set of them is a round of its own to learn.
      const key = bids.join("");
      let tree = trees.get(key);
      if (tree === undefined) trees.set(key, (tree = new PlayoutTree(luck, reward, playOn)));
      const state = buildSearchState({ ...own, bids }, hands);
      tree.play(state, curiosity);
      if (counts) tally.add(state);
    }
  });
  return branches.map(({ tally }) => tally.outlook());
}

// The same row of random numbers for everyone who asks.
function oneChance(rng: Rng): () => Rng {
  const seed = Math.floor(rng() * 2 ** 32);
  return () => mulberry32(seed);
}

function judge(playouts: number, playout: (curiosity: number | undefined, counts: boolean) => void): void {
  if (!Number.isInteger(playouts) || playouts < 2) {
    throw new RangeError(`At least two playouts are needed: ${playouts}`);
  }
  const learning = Math.floor(playouts * LEARNING);
  for (let nth = 0; nth < playouts; nth += 1) {
    const counts = nth >= learning;
    playout(counts ? CURIOSITY_AFTER : undefined, counts);
  }
}

class Tally {
  private playouts = 0;
  private readonly sums = { points: 0, ahead: 0, makes: [0, 0, 0, 0] as SeatTuple<number>, winner: [0, 0, 0, 0] as SeatTuple<number>, place: 0, placeWhenMade: 0 };
  private readonly holds: { readonly bit: number; count: number }[] = [];

  constructor(private readonly view: PlayerView, private readonly standing: Standing | undefined) {
    for (let tile = 0; tile < 28; tile += 1) {
      if ((view.hand & tileBit(tile)) !== 0) this.holds.push({ bit: tileBit(tile), count: 0 });
    }
  }

  add(state: SearchState): void {
    const { bids, taken, firstWinner, winningTiles } = state;
    const { sums, view, standing } = this;
    let all = 0;
    let own = 0;
    for (const seat of [0, 1, 2, 3] as const) {
      const points = score(bids[seat], taken[seat]);
      all += points;
      if (seat === view.seat) own = points;
      if (bids[seat] === taken[seat]) sums.makes[seat] += 1;
    }
    sums.points += own;
    sums.ahead += own - (all - own) / 3;
    sums.winner[firstWinner as Seat] += 1;
    for (const tile of this.holds) if ((winningTiles & tile.bit) !== 0) tile.count += 1;
    if (standing !== undefined) {
      const place = placeAfter(state, view.seat, standing, this.playouts);
      sums.place += place;
      if (bids[view.seat] === taken[view.seat]) sums.placeWhenMade += place;
    }
    this.playouts += 1;
  }

  outlook(): ToldOfBid {
    const mean = (sum: number): number => sum / this.playouts;
    const bySeat = ([a, b, c, d]: SeatTuple<number>): SeatTuple<number> => [mean(a), mean(b), mean(c), mean(d)];
    const { points, ahead, makes, winner, place, placeWhenMade } = this.sums;
    const made = makes[this.view.seat];
    return {
      points: mean(points),
      ahead: mean(ahead),
      makes: bySeat(makes),
      winner: bySeat(winner),
      holds: this.holds.map(({ count }) => mean(count)),
      ...(this.standing === undefined ? {} : { place: mean(place), ...(made === 0 ? {} : { placeWhenMade: placeWhenMade / made }) })
    };
  }
}
