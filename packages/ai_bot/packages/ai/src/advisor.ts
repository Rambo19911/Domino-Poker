// The Sage: which move brings a player the most points, against the others at the table. The bots
// play to land their bid exactly; a player is after points, and those are not always the same thing:
// with a bid of 0, or one that is passed or lost, every trick taken is worth 5 and denies it to
// somebody else. The search is the bots' own (`chooseMove`); only what it aims at is different, and
// how it deals the hands that nobody has seen.

import type { GameState, Move, PlayerView, Rng, Seat, SeatTuple } from "@domino-poker/engine";
import { score, tileBit } from "@domino-poker/engine";
import { createBehaviorReward, type BotBehaviorConfig } from "./behavior.js";
import { sampleDeal } from "./dealer.js";
import { inferConstraints, type RevealedTile } from "./inference.js";
import { chooseMove, seatInclusionReward, type Determinizer, type RewardFn } from "./ismcts.js";
import { bidProbability, DEFAULT_PROFILE, type OpponentProfile } from "./profiling.js";
import { estimateExpectedTricks } from "./rollout.js";

const SEATS: readonly Seat[] = [0, 1, 2, 3];

// Whom a bot hunts and how; `undefined`: it plays for its own bid.
export type SeatBehavior = Omit<BotBehaviorConfig, "botSeat"> | undefined;

export type AdviceOptions = {
  iterations: number;
  // By the seat; the player's own is not read.
  behaviors?: readonly SeatBehavior[];
  // Tiles of other hands that lie face up.
  revealed?: readonly RevealedTile[];
};

export function adviseMove(view: PlayerView, rng: Rng, { iterations, behaviors, revealed }: AdviceOptions): Move {
  return chooseMove(view, rng, {
    iterations,
    reward: createAdviceReward(view, behaviors),
    determinizer: dealsLikeTheBids(view, rng, revealed)
  }).move;
}

// What the round brings: for the player, their points beside the mean of the others, so that a
// trick that spoils somebody's bid counts too; for each of the others, what that one plays for.
export function createAdviceReward(view: PlayerView, behaviors: readonly SeatBehavior[] = []): RewardFn {
  const player = view.seat;
  const unit = STAKE_SHARE * stake(view);
  const hunters = SEATS.flatMap((botSeat) => {
    const behavior = behaviors[botSeat];
    return botSeat === player || behavior === undefined ? [] : [{ botSeat, reward: createBehaviorReward({ ...behavior, botSeat }) }];
  });
  const scratch = new Float64Array(4);

  return (state, out) => {
    for (const seat of SEATS) {
      out[seat] = seatInclusionReward(state.taken[seat], state.bids[seat]);
    }
    for (const { botSeat, reward } of hunters) {
      reward(state, scratch);
      out[botSeat] = scratch[botSeat] as number;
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
