// The Sage: which move brings a player the most points, against the others at the table. The bots
// play to land their bid exactly; a player is after points, and those are not always the same thing:
// with a bid of 0, or one that is passed or lost, every trick taken is worth 5 and denies it to
// somebody else. The search is the bots' own (`chooseMove`); only what it aims at is different, and
// how it deals the hands that nobody has seen.

import type { GameState, Move, PlayerView, Rng, Seat, SeatTuple } from "@domino-poker/engine";
import { ACE_MASK, appendTrickMove, getTile, score, tileBit, TRUMP_RANK, trickWinner } from "@domino-poker/engine";
import { sampleDeal } from "./dealer.js";
import { inferConstraints, type RevealedTile } from "./inference.js";
import { chooseMove, seatInclusionReward, type Determinizer, type MoveEvaluation, type RewardFn } from "./ismcts.js";
import { bidProbability, DEFAULT_PROFILE, type OpponentProfile } from "./profiling.js";
import { estimateExpectedTricks } from "./rollout.js";

const SEATS: readonly Seat[] = [0, 1, 2, 3];

export type AdviceOptions = {
  iterations: number;
  // Tiles of other hands that lie face up.
  revealed?: readonly RevealedTile[];
};

export function adviseMove(view: PlayerView, rng: Rng, { iterations, revealed }: AdviceOptions): Move {
  const { move, stats } = chooseMove(view, rng, {
    iterations,
    reward: createAdviceReward(view),
    determinizer: dealsLikeTheBids(view, rng, revealed)
  });
  return sensibleAmongEquals(view, move, stats.evaluations);
}

// So close in points, the search names now one tile and now the other.
const EQUAL_POINTS = 0.5;
// Of the best move's looks: a thousand of the 50,000 there are, whose average is sure to about as much.
const ENOUGH_LOOKS = 0.02;

// Of tiles worth the same that do the same in this trick, a player who wants tricks keeps the strong
// ones, and one who wants no more gets rid of them. A tile that leads is another matter: which one it
// is changes the whole trick.
function sensibleAmongEquals(view: PlayerView, best: Move, evaluations: readonly MoveEvaluation[]): Move {
  const found = evaluations.find(({ move }) => move === best);
  if (view.trick.isEmpty || found === undefined) return best;
  const least = found.reward - EQUAL_POINTS / pointsUnit(view);
  const equals = evaluations.filter(
    ({ move, visits, reward }) => reward >= least && visits >= ENOUGH_LOOKS * found.visits && takes(view, move) === takes(view, best)
  );
  const wantsTricks = view.bids[view.seat] === 0 || view.bids[view.seat] !== view.taken[view.seat];
  const sign = wantsTricks ? 1 : -1;
  return equals.reduce((one, other) => (sign * strength(other.move.tile) < sign * strength(one.move.tile) ? other : one)).move;
}

const takes = ({ trick, seat }: PlayerView, move: Move): boolean => trickWinner(appendTrickMove(trick, seat, move)) === seat;

// What a tile is worth in the hand: a trump above an ace, an ace above the rest.
function strength(tile: number): number {
  const rank = TRUMP_RANK[tile] as number;
  if (rank !== -1) return 200 + rank;
  const { a, b } = getTile(tile);
  return ((ACE_MASK & tileBit(tile)) !== 0 ? 100 : 0) + a + b;
}

// What the round brings: for the player, their points beside the mean of the others, so that a
// trick that spoils somebody's bid counts too. The others are taken to play for their bids, the
// bosses that hunt the player as well: to tell the search of those was measured and gained nothing.
export function createAdviceReward(view: PlayerView): RewardFn {
  const player = view.seat;
  const unit = pointsUnit(view);

  return (state, out) => {
    for (const seat of SEATS) {
      out[seat] = seatInclusionReward(state.taken[seat], state.bids[seat]);
    }
    out[player] = pointsAhead(state, player) / unit;
  };
}

function pointsAhead({ bids, taken }: GameState, player: Seat): number {
  let others = 0;
  for (const seat of SEATS) {
    if (seat !== player) others += score(bids[seat], taken[seat]);
  }
  return score(bids[player], taken[player]) - others / 3;
}

// The search weighs a gain against its own curiosity, which expects gains of about 1. So the points
// are counted in what the player can still win or lose: a bid of 3 is 50 points, and once there is
// no bid to make a few tricks of 5 each decide. The share is measured: see tools/bot-benchmark.
const STAKE_SHARE = 0.7;
const FEW_TRICKS = 20;

const pointsUnit = (view: PlayerView): number => STAKE_SHARE * stake(view);

function stake({ seat, bids, taken, history }: PlayerView): number {
  const bid = bids[seat];
  const needed = bid - taken[seat];
  const tricksLeft = 7 - Math.floor(history.length / 4);
  if (bid === 0 || needed < 0 || needed > tricksLeft) return FEW_TRICKS;
  return score(bid, bid) - score(bid, bid - 1);
}

// How the bots' bids lie around `estimateExpectedTricks`, measured over 1,600 of them. The estimate
// gives the first to play a trick more than they bid.
const BIDDER: OpponentProfile = { ...DEFAULT_PROFILE, bidSigma: 0.8 };
const FIRST_BIDDER: OpponentProfile = { ...BIDDER, bidBias: -1 };
// Now and then somebody bids what no hand explains. Then the other bids still tell the deals apart.
const ODD_BID = 0.02;
// Many, for a rare set of bids leaves only one deal in ten that counts; they take some 20 ms.
const DEALS = 16_000;

// The unseen tiles, dealt as the rules and the play so far allow, and the more often the better the
// hands fit what was bid on them: who bid 4 holds trumps. Dealt once and then drawn from.
export function dealsLikeTheBids(view: PlayerView, rng: Rng, revealed?: readonly RevealedTile[]): Determinizer {
  const constraints = inferConstraints(view, revealed);
  const played: SeatTuple<number> = [0, 0, 0, 0];
  for (const { seat, move } of view.history) {
    played[seat] |= tileBit(move.tile);
  }

  const deals: SeatTuple<number>[] = [];
  const weightUpTo: number[] = [];
  let total = 0;
  for (let deal = 0; deal < DEALS; deal += 1) {
    const { hands } = sampleDeal(constraints, rng);
    let weight = 1;
    for (const seat of SEATS) {
      if (seat === view.seat) continue;
      // The bid was made on the whole hand, so what has been played of it counts too.
      const expected = estimateExpectedTricks(hands[seat] | played[seat], seat, view.firstSeat);
      weight *= ODD_BID + bidProbability(view.bids[seat], expected, seat === view.firstSeat ? FIRST_BIDDER : BIDDER);
    }
    total += weight;
    deals.push(hands);
    weightUpTo.push(total);
  }

  return (draw) => {
    const at = draw() * total;
    let low = 0;
    let high = DEALS - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((weightUpTo[middle] as number) > at) high = middle;
      else low = middle + 1;
    }
    return deals[low] as SeatTuple<number>;
  };
}
