import { createSeededRng } from "@domino-poker/core/multiplayer";
import { createAdviceReward, evaluateMoves, seatInclusionReward, type RewardFn } from "@domino-poker/ai";
import type { Move, PlayerView, Seat } from "@domino-poker/engine";
import type { MatchReview, ReviewDecision } from "@domino-poker/shared";

import { assemblePlayerView, clampSeat, toBotMove, toTileIndex } from "../bot/playerView";
import { mistakeKind } from "./mistakeKind";
import { skipReason, type ReviewedMove, type ReviewOutcome } from "./reviewedMove";

/** The bot's search over a finished game's moves. Heavy: only the review's worker and the tests take it in. */

/** A mistake costs at least this much of the chance to make the bid. */
export const LEAST_GAP = 0.08;

/** How hard a decision is looked at. The numbers are measured: see `reviewQuality.test.ts`. */
export const REVIEW = {
  /** Games played out for each move in a first look at all of them. */
  quick: 2000,
  /** A first gap below this is no mistake: most moves end here, in a fraction of the time. */
  doubt: 0.02,
  /** The better-looking moves that are then compared with the one played, */
  contenders: 3,
  /** this many times over, each time afresh: how far these disagree is the search's own noise, */
  looks: 3,
  /** with so many games for each move. */
  full: 8000
};

/** This near to never or always, in every move there was, the bid did not hang on the choice. */
const DECIDED = 0.005;

/**
 * Looks at one of the game's decisions. The chance comes from the game's id and the decision's
 * number alone, so the same move is told the same way however often the game is reviewed.
 */
export function reviewMove({ matchId, decisions, ...review }: MatchReview, index: number, search = REVIEW): ReviewOutcome {
  const seat = clampSeat(review.seat);
  const decision = decisions[index]!;
  const skipped = skipReason(decision, seat);
  if (skipped !== null) return { index, skipped };

  const { legal } = decision;
  const view = viewOf(decision, seat);
  const moves = legal.map((move) => botMove(decision, move));
  const revealed = decision.revealed.map((one) => ({ seat: clampSeat(one.seat), tile: toTileIndex(one.tile) }));
  /** The chance to make the bid with each of the moves `chosen`, or whatever else `reward` tells of. */
  const look = (chosen: readonly number[], iterations: number, nth: number, reward = makingTheBid(seat)): number[] =>
    evaluateMoves(view, createSeededRng(`${matchId}:${index}:${nth}`), { iterations, moves: chosen.map((one) => moves[one]!), reward, revealed }).map((move) => move.reward);

  const all = legal.map((_move, nth) => nth);
  const played = moves.findIndex((move) => sameMove(move, botMove(decision, decision.played)));
  const quick = look(all, search.quick, 0);
  if (Math.max(...quick) <= DECIDED || Math.min(...quick) >= 1 - DECIDED) return { index, skipped: "decided" };
  const byChance = all.filter((one) => one !== played).sort((one, other) => quick[other]! - quick[one]!);
  if (quick[byChance[0]!]! - quick[played]! < search.doubt) {
    const best = quick[byChance[0]!]! > quick[played]! ? byChance[0]! : played;
    return told(best, [quick[played]!], [quick[best]!]);
  }

  const chosen = [played, ...byChance.slice(0, search.contenders)];
  const looks = Array.from({ length: search.looks }, (_none, nth) => look(chosen, search.full, nth + 1));
  const chances = chosen.map((_one, column) => looks.map((row) => row[column]!));
  const means = chances.map(mean);
  const likeliest = (columns: readonly number[]): number => columns.reduce((one, other) => (means[other]! > means[one]! ? other : one));
  let best = likeliest([...chosen.keys()]);
  if (compare(chances[0]!, chances[best]!).sureness > 1) {
    // Making the bid more often is no better where it brings no more points: a trick taken with a bid of 0 is worth 5.
    const points = look(chosen, search.full, search.looks + 1, createAdviceReward(view));
    best = likeliest([...chosen.keys()].filter((column) => column === 0 || points[column]! > points[0]!));
  }
  return told(chosen[best]!, chances[0]!, chances[best]!);

  function told(best: number, before: readonly number[], after: readonly number[]): ReviewOutcome {
    const compared = compare(before, after);
    return { index, played: decision.played, best: legal[best]!, ...compared, mistake: compared.sureness > 1 ? mistakeKind(view, moves[played]!, moves[best]!) : null };
  }
}

/** The chances of two moves, each looked at several times over. The more the looks disagree, the wider a gap has to be. */
export function compare(played: readonly number[], best: readonly number[]): Pick<ReviewedMove, "before" | "after" | "gap" | "sureness"> {
  const [before, after] = [mean(played), mean(best)];
  const gap = after - before;
  return { before, after, gap, sureness: gap / Math.max(LEAST_GAP, 2 * Math.sqrt(variance(played) + variance(best))) };
}

/** How often the player makes the bid, which is what the review tells of. The others play as the bots do. */
function makingTheBid(player: Seat): RewardFn {
  return ({ taken, bids }, out) => {
    for (const seat of [0, 1, 2, 3] as const) out[seat] = seatInclusionReward(taken[seat], bids[seat]);
    out[player] = taken[player] === bids[player] ? 1 : 0;
  };
}

/** What the player knew at that decision, but for the tiles that lay face up. */
export function viewOf({ hand, bids, tricksWon, table }: ReviewDecision, seat: Seat): PlayerView {
  const plays = table.map(({ seat: playerIndex, ...move }) => ({ playerIndex, ...move }));
  const over = plays.length - (plays.length % 4);
  const completedTricks = Array.from({ length: over / 4 }, (_none, trick) => plays.slice(trick * 4, trick * 4 + 4));
  return assemblePlayerView({
    seat,
    hand,
    bids: [...bids],
    taken: [...tricksWon],
    dealerIndex: table[0]?.seat ?? seat,
    trickSource: { completedTricks, currentTrick: plays.slice(over), currentPlayerIndex: seat }
  });
}

const botMove = ({ table }: ReviewDecision, move: ReviewDecision["played"]): Move => toBotMove({ playerIndex: 0, ...move }, table.length % 4 === 0);
const sameMove = (one: Move, other: Move): boolean => one.tile === other.tile && one.calledPip === other.calledPip;
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** 0 for a single look, which tells nothing of it. */
function variance(values: readonly number[]): number {
  const middle = mean(values);
  return values.reduce((sum, value) => sum + (value - middle) ** 2, 0) / Math.max(1, values.length - 1);
}
