// Who plays a round on where the search's tree ends, when what is asked is what a position is worth. The
// bots' own rule of thumb (`chooseRolloutMove`) is too plain for that: it leads out its trumps, so the
// last tricks fall to whoever kept a double, and a hand of doubles looks far better than it is. This one
// plays like the bots themselves, and in the player's seat like The Sage: it was shown some 100,000 of
// their moves, and learned how much each thing about a move counts with them. The weights come from
// tools/bot-benchmark/src/learnPolicy.ts.

import type { GameState, Move, Rng, Seat } from "@domino-poker/engine";
import { currentTrickSeat, getTile, legalMoves, PIP_RANK, popcount, SUIT_MASK, tileBit, TILE_COUNT, TRUMP_MASK, TRUMP_RANK, TRUMP_STRONGER_THAN, type TrickState } from "@domino-poker/engine";
import type { PlayOn } from "./ismcts.js";
import { BOT_WEIGHTS, SAGE_WEIGHTS } from "./policyWeights.js";

// What is told of a move, each about 0 to 1, and then all of it once more, times how pressed the player is.
export const FEATURES = 11;
export const WEIGHTS = 2 * FEATURES;
// Leading or following, by what the player is after.
export const SITUATIONS = 6;

// The tiles of a number that are higher than one of its ranks.
const HIGHER: readonly Int32Array[] = PIP_RANK.map((ranks, pip) =>
  Int32Array.from({ length: 9 }, (_none, rank) => {
    let higher = 0;
    for (let tile = 0; tile < TILE_COUNT; tile += 1) {
      if ((ranks[tile] as number) > rank && ((SUIT_MASK[pip] as number) & tileBit(tile)) !== 0) higher |= tileBit(tile);
    }
    return higher;
  })
);

export type Situation = { readonly nth: number; readonly pressure: number };

// `wantsAny`: a trick is worth having though there is no bid to make with it.
export function situationOf(state: GameState, seat: Seat, wantsAny: boolean): Situation {
  const bid = state.bids[seat];
  const needed = bid - state.taken[seat];
  const tricksLeft = 7 - (state.history.length >> 2);
  const isFree = needed < 0 || needed > tricksLeft || (wantsAny && bid === 0);
  const aim = isFree ? 2 : needed > 0 ? 0 : 1;
  return { nth: (state.trick.isEmpty ? 0 : 3) + aim, pressure: aim === 0 ? needed / tricksLeft : tricksLeft / 7 };
}

// `unseen`: what the others hold between them, which everybody can count.
export function describeMove(trick: TrickState, hand: number, unseen: number, move: Move, out: Float64Array): void {
  out.fill(0);
  if (trick.isEmpty) describeLead(hand, unseen, move, out);
  else describeFollow(trick, hand, unseen, move, out);
}

function describeLead(hand: number, unseen: number, { tile, calledPip }: Move, out: Float64Array): void {
  const trumpRank = TRUMP_RANK[tile] as number;
  if (trumpRank !== -1) {
    const beaters = popcount(unseen & (TRUMP_STRONGER_THAN[trumpRank] as number));
    out[0] = 1;
    out[1] = trumpRank / 8;
    out[2] = beaters === 0 ? 1 : 0;
    out[3] = beaters / 10;
    out[9] = popcount(hand & TRUMP_MASK) / 4;
    return;
  }
  const suit = SUIT_MASK[calledPip] as number;
  const rank = (PIP_RANK[calledPip] as Int8Array)[tile] as number;
  const higher = popcount(unseen & ((HIGHER[calledPip] as Int32Array)[rank] as number));
  const trumps = popcount(unseen & TRUMP_MASK);
  const others = popcount(hand & suit) - 1;
  out[2] = higher + trumps === 0 ? 1 : 0;
  out[3] = (higher + trumps) / 10;
  out[4] = higher === 0 ? 1 : 0;
  out[5] = others / 5;
  out[6] = popcount(unseen & suit) / 7;
  out[7] = rank / 8;
  out[8] = others === 0 ? 1 : 0;
  out[10] = trumps / 8;
}

function describeFollow(trick: TrickState, hand: number, unseen: number, { tile }: Move, out: Float64Array): void {
  const toCome = 3 - trick.plays.length;
  const trumpRank = TRUMP_RANK[tile] as number;
  const pip = trick.calledPip;
  let wins = false;
  let beaters = 0;
  if (trumpRank !== -1) {
    wins = trumpRank > trick.maxTrumpRank;
    beaters = popcount(unseen & (TRUMP_STRONGER_THAN[trumpRank] as number));
    out[0] = 1;
    out[1] = trumpRank / 8;
    out[10] = popcount(hand & TRUMP_MASK) / 4;
  } else if (pip !== -1 && ((SUIT_MASK[pip] as number) & tileBit(tile)) !== 0) {
    const ranks = PIP_RANK[pip] as Int8Array;
    const rank = ranks[tile] as number;
    wins = !trick.anyTrumpPlayed && trick.plays.every((play) => (ranks[play.move.tile] as number) < rank);
    beaters = popcount(unseen & (TRUMP_MASK | ((HIGHER[pip] as Int32Array)[rank] as number)));
    out[6] = rank / 8;
  } else {
    const { a, b } = getTile(tile);
    out[7] = 1;
    out[8] = Math.max((PIP_RANK[a] as Int8Array)[tile] as number, (PIP_RANK[b] as Int8Array)[tile] as number) / 8;
    out[9] = (popcount(hand & ((SUIT_MASK[a] as number) | (SUIT_MASK[b] as number))) - 1) / 5;
  }
  if (wins) {
    out[2] = 1;
    out[3] = toCome === 0 || beaters === 0 ? 1 : 0;
    out[4] = beaters / 10;
    out[5] = toCome / 3;
  }
}

export function preference(told: Float64Array, pressure: number, weights: readonly number[]): number {
  let sum = 0;
  for (let nth = 0; nth < FEATURES; nth += 1) {
    sum += (told[nth] as number) * ((weights[nth] as number) + pressure * (weights[FEATURES + nth] as number));
  }
  return sum;
}

// The bots differ among themselves, and so do their moves. The player is to play well: nearly always the
// likeliest move of The Sage.
const FIRMNESS = 4;

// The others play for their bids, as the bots do; `player` is after points, as The Sage is.
export function playOnFor(player: Seat): PlayOn {
  const told = new Float64Array(FEATURES);
  const moves: Move[] = [];
  const upTo: number[] = [];
  return (state: GameState, rng: Rng) => {
    const seat = currentTrickSeat(state.trick);
    const hand = state.hands[seat];
    legalMoves(hand, state.trick, moves);
    if (moves.length === 1) return moves[0] as Move;
    const unseen = (state.hands[0] | state.hands[1] | state.hands[2] | state.hands[3]) & ~hand;
    const { nth, pressure } = situationOf(state, seat, seat === player);
    const weights = (seat === player ? SAGE_WEIGHTS : BOT_WEIGHTS)[nth] as readonly number[];
    const firmness = seat === player ? FIRMNESS : 1;
    let total = 0;
    for (let index = 0; index < moves.length; index += 1) {
      describeMove(state.trick, hand, unseen, moves[index] as Move, told);
      total += Math.exp(firmness * preference(told, pressure, weights));
      upTo[index] = total;
    }
    const at = rng() * total;
    let chosen = 0;
    while (chosen < moves.length - 1 && (upTo[chosen] as number) <= at) chosen += 1;
    return moves[chosen] as Move;
  };
}
