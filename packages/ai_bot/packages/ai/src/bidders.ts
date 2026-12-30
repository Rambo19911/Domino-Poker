// The bids of the others, told from their hands: for a round in which some have yet to bid. Measured
// over 8,000 bids of the bots: a bid lies around a line through `estimateExpectedTricks`, and who
// opens the first trick (and so bids last) is told a trick too many by it.

import type { PlayerView, Rng, Seat, SeatTuple } from "@domino-poker/engine";
import { sampleDeal } from "./dealer.js";
import { inferConstraints, type RevealedTile } from "./inference.js";
import type { Determinizer } from "./ismcts.js";
import { estimateExpectedTricks } from "./rollout.js";

const BIDDER = { from: -1.1, perTrick: 1.55, spread: 0.8 };
const OPENING_BIDDER = { from: -1.8, perTrick: 1.2, spread: 1 };
// Now and then somebody bids what no hand explains.
const ODD_BID = 0.02;
const DEALS = 8_000;

export function drawBid(hand: number, seat: Seat, firstSeat: Seat, rng: Rng): number {
  const { middle, spread } = bidderOf(hand, seat, firstSeat);
  const normal = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  return Math.min(7, Math.max(0, Math.round(middle + spread * normal)));
}

function bidLikelihood(bid: number, hand: number, seat: Seat, firstSeat: Seat): number {
  const { middle, spread } = bidderOf(hand, seat, firstSeat);
  // A hand worth less than nothing bids 0 as surely as one worth nothing.
  const off = bid === 0 ? Math.max(0, middle) : bid - middle;
  return ODD_BID + Math.exp(-0.5 * (off / spread) ** 2);
}

function bidderOf(hand: number, seat: Seat, firstSeat: Seat): { readonly middle: number; readonly spread: number } {
  const { from, perTrick, spread } = seat === firstSeat ? OPENING_BIDDER : BIDDER;
  return { middle: from + perTrick * estimateExpectedTricks(hand, seat, firstSeat), spread };
}

// The unseen tiles of a round nobody has played in yet, dealt the more often the better they fit the bids
// made so far (-1: none yet). A known tile is always dealt to who holds it. Dealt once and then drawn from.
export function dealsKnowingBids(view: PlayerView, rng: Rng, revealed?: readonly RevealedTile[]): Determinizer {
  const constraints = inferConstraints(view, revealed);
  const known = ([0, 1, 2, 3] as const).filter((seat) => seat !== view.seat && view.bids[seat] !== -1);
  if (known.length === 0) return (draw) => sampleDeal(constraints, draw).hands;

  let total = 0;
  const deals = Array.from({ length: DEALS }, () => {
    const { hands } = sampleDeal(constraints, rng);
    total += known.reduce<number>((weight, seat) => weight * bidLikelihood(view.bids[seat], hands[seat], seat, view.firstSeat), 1);
    return { hands, upTo: total };
  });
  return (draw) => {
    const at = draw() * total;
    let [low, high] = [0, DEALS - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (deals[middle]!.upTo > at) high = middle;
      else low = middle + 1;
    }
    return deals[low]!.hands as SeatTuple<number>;
  };
}
