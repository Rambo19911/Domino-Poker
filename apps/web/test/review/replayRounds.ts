import { applyBid, applyMove, createGameState, createPlayerView, currentTrickSeat, isTrump, mulberry32, legalMoves, scores, tileIndex, tileMask, type GameState, type Move, type Rng, type Seat, type SeatTuple } from "@domino-poker/engine";
import type { MatchReview } from "@domino-poker/shared";

import type { Player } from "./botGames";

/** The rounds of a finished game played again from one of the player's choices on, with the tiles everybody really held. */

export interface Table {
  /** In the player's place. */
  readonly player: Player;
  readonly opponents: Player;
}

/** What the player ends with, beside the mean of the others, after `move` in place of the tile of that decision. */
export function replayFrom(review: MatchReview, index: number, move: Move, table: Table): number {
  const { round, table: played, bids } = review.decisions[index]!;
  const { hands, lead } = dealOf(review, round);
  let state = createGameState(hands, lead);
  for (let turn = 0; turn < 4; turn += 1) state = applyBid(state, ((lead + turn) & 3) as Seat, bids[(lead + turn) & 3]!);
  for (const [nth, { tile, declaredNumber }] of played.entries()) {
    const tileNumber = tileIndex(tile.side1, tile.side2);
    state = applyMove(state, { tile: tileNumber, calledPip: nth % 4 !== 0 || isTrump(tileNumber) ? -1 : (declaredNumber ?? tile.side1) });
  }
  return aheadAtEnd(applyMove(state, move), review.seat, table);
}

/** The same after the player bids `bid`; who bids after them does so anew. */
export function replayBid(review: MatchReview, round: number, bid: number, table: Table): number {
  const { hands, lead } = dealOf(review, round);
  const { bids } = review.decisions.find((one) => one.round === round)!;
  const start = createGameState(hands, lead);
  const told: SeatTuple<number> = [-1, -1, -1, -1];
  // Who leads the first trick bids last.
  for (let turn = 1, isLater = false; turn <= 4; turn += 1) {
    const seat = ((lead + turn) & 3) as Seat;
    const view = { ...createPlayerView(start, seat), bids: [...told] as SeatTuple<number> };
    told[seat] = seat === review.seat ? bid : isLater ? table.opponents.bid(view, chanceOf(start, seat)) : bids[seat]!;
    if (seat === review.seat) isLater = true;
  }
  let state = start;
  for (let turn = 0; turn < 4; turn += 1) state = applyBid(state, ((lead + turn) & 3) as Seat, told[(lead + turn) & 3]!);
  return aheadAtEnd(state, review.seat, table);
}

function dealOf({ playedRounds }: MatchReview, round: number): { readonly hands: SeatTuple<number>; readonly lead: Seat } {
  const { plays } = playedRounds!.find((one) => one.round === round)!;
  const hand = (seat: number): number => tileMask(plays.filter((play) => play.seat === seat).map(({ tile }) => tileIndex(tile.side1, tile.side2)));
  return { hands: [hand(0), hand(1), hand(2), hand(3)], lead: plays[0]!.seat as Seat };
}

function aheadAtEnd(from: GameState, player: number, { player: own, opponents }: Table): number {
  let state = from;
  while (state.phase === "PLAYING") {
    const seat = currentTrickSeat(state.trick);
    const view = createPlayerView(state, seat);
    const legal = legalMoves(view.hand, view.trick);
    state = applyMove(state, legal.length === 1 ? legal[0]! : (seat === player ? own : opponents).move(view, chanceOf(state, seat)));
  }
  const points = scores(state);
  const mine = points[player]!;
  return mine - (points.reduce((sum, one) => sum + one, 0) - mine) / 3;
}

/** The same position is always thought over the same way, so that two rounds part only where the choice does. */
const chanceOf = ({ hands, history }: GameState, seat: number): Rng =>
  mulberry32(history.reduce((seed, { move }) => Math.imul(seed ^ (move.tile * 8 + move.calledPip + 1), 0x01000193) ^ (seed >>> 13), Math.imul(seat + 1, 0x9e3779b1) ^ hands[seat]!) >>> 0);
