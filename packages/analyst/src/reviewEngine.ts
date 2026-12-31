import { differenceThatLasts, lookAtBids, lookAtMoves, type Outlook, type RevealedTile } from "@domino-poker/ai";
import { tileEquals } from "@domino-poker/core";
import { createSeededRng } from "@domino-poker/core/multiplayer";
import type { Move, PlayerView, Seat, SeatTuple } from "@domino-poker/engine";
import type { MatchReview, ReviewDecision } from "@domino-poker/shared";

import { assemblePlayerView, clampSeat, toBotMove, toTileIndex } from "./playerView.ts";
import { gradeOf, justOpened, rounded, type BidAnalysis, type Depth, type MoveAnalysis, type MoveProspect, type Prospect } from "./gameAnalysis.ts";
import { tricksOf } from "./gameView.ts";
import { bidReasons, moveReasons } from "./reasons.ts";
import { biddingPlace, bidsKnown, roundsOf, type RoundFacts } from "./rounds.ts";
import { standingBefore } from "./standing.ts";

/** The search over a finished game's bids and tiles. Heavy: only the review's workers and the tests take it in. */

/** How hard a choice is looked at. The numbers are measured: see `apps/web/test/review/reviewQuality.test.ts`. */
export const EFFORT = {
  /** Rounds played out for each bid or tile in a first look at all of the game. */
  quick: 2000,
  /** Then it is looked at this many times over, each time afresh: how far these disagree is the search's own noise, */
  looks: 4,
  /** with so many rounds for each tile or bid: more in all than the hardest bot plays out for a move. */
  tile: 5000,
  bid: 4000,
  /** Of many tiles the one played and so many of the best-looking others are compared deeply, */
  contenders: 4
  // and any other that looked better than the best of those then does.
};

/** By less than this, in points, no choice is told to be better than another. */
const LEAST_LOSS = 1;
/** The same of the mean place, 1 to 4, in the last two rounds. */
const LEAST_PLACE = 0.03;

/** What the best bid of a hand comes to on average, beside the others, by the player's place in the bidding: of 900 deals, give or take 0.6. */
const USUAL_WORTH = [5.5, 6.6, 6.5, 7.5];

/**
 * Looks at the bid of one round. The chance here and below comes from the game's id, the round and the trick
 * alone, so a game always ends with the same verdict, whichever worker looked and when, and whether or not
 * what the clock chose is among the decisions.
 */
export function judgeBid(review: MatchReview, round: number, depth: Depth, effort = EFFORT): BidAnalysis {
  const facts = roundsOf(review).find((one) => one.round === round)!;
  const { bid } = facts;
  const ownBid = facts.bidBy === "player";
  const seat = clampSeat(review.seat);
  const view = bidViewOf(facts, seat);
  const opened = justOpened(review, { kind: "bid", round });
  const standing = standingBefore(review, round);
  const looksKnowing = (tiles: readonly KnownTile[]): Outlook[][] => {
    const revealed = tiles.map(toRevealed);
    const look = (nth: number, playouts: number): Outlook[] => lookAtBids(view, createSeededRng(`${review.matchId}:bid:${round}:${nth}`), { playouts, revealed, standing });
    return depth === "quick" ? [look(0, effort.quick)] : times(effort.looks, (nth) => look(nth + 1, effort.bid));
  };

  const looks = looksKnowing(opened);
  const bids = averageOf(looks);
  const best = bestOf(bids);
  const better = ownBid ? betterThan(bid, looks) : bid;
  const loss = lossOf(bids, bid, better);
  return {
    round,
    depth,
    options: bids.map((one) => prospect(one, seat)),
    bid,
    best: ownBid ? better : best,
    ...withoutEye(better, ownBid && depth === "deep" && opened.length > 0, () => betterThan(better, looksKnowing([]))),
    loss,
    grade: ownBid ? gradeOf(loss) : null,
    reasons: loss > 0 ? bidReasons(view, [bid, better], [bids[bid]!, bids[better]!]) : [],
    hand: { worth: rounded(Math.max(...bids.map(({ ahead }) => ahead)), 10), usual: USUAL_WORTH[biddingPlace(facts, seat) - 1]! }
  };
}

/** Looks at one tile the player chose where the rules allowed another. */
export function judgeMove(review: MatchReview, index: number, depth: Depth, effort = EFFORT): MoveAnalysis {
  const seat = clampSeat(review.seat);
  const decision = review.decisions[index]!;
  const view = viewOf(decision, seat);
  const moves = decision.legal.map((move) => botMove(decision, move));
  const played = moves.findIndex((move) => sameMove(move, botMove(decision, decision.played)));
  const share = differenceThatLasts(view);
  const standing = standingBefore(review, decision.round);
  /** The best move for who knows these tiles, which is `held` unless another is better by enough to tell. */
  const compareKnowing = (tiles: readonly KnownTile[], held: number) => {
    const revealed = tiles.map(toRevealed);
    const look = (nth: number, playouts: number, chosen: readonly number[]): Outlook[] =>
      lookAtMoves(view, createSeededRng(`${review.matchId}:${decision.round}:${decision.trick}:${nth}`), { playouts, revealed, standing, moves: chosen.map((one) => moves[one]!) });
    const first = look(0, effort.quick, [...moves.keys()]);
    const { chosen, looks } = depth === "quick" ? { chosen: [...moves.keys()], looks: [first] } : compareDeeply(first, held, effort, look);
    return { first, chosen, looks, best: chosen[betterThan(chosen.indexOf(held), looks, share)]! };
  };

  const { first, chosen, looks, best } = compareKnowing(decision.revealed, played);
  const compared = averageOf(looks);
  const outlooks = nearer(first.map((one, move) => compared[chosen.indexOf(move)] ?? one), seat, share);
  const loss = lossOf(outlooks, played, best);
  const opened = justOpened(review, { kind: "move", index });
  const knownBefore = decision.revealed.filter(({ tile }) => !opened.some((one) => tileEquals(one.tile, tile)));
  const taker = tricksOf(review, { round: decision.round, moves: [] })[decision.trick - 1]!.winner;
  return {
    index,
    depth,
    options: outlooks.map((one) => moveProspect(one, seat)),
    played,
    best,
    ...withoutEye(best, depth === "deep" && opened.length > 0, () => compareKnowing(knownBefore, best).best),
    loss,
    grade: gradeOf(loss),
    reasons: loss > 0 ? moveReasons(view, taker, [moves[played]!, moves[best]!], [outlooks[played]!, outlooks[best]!]) : []
  };
}

/** How hard two choices are compared: each looked at so many times over, and each time that many rounds are played out for it. */
export const EFFORT_FOR_TWO = { looks: 4, tile: 1000, bid: 500 };

/** What the player knew as they were to bid, and at one of the decisions. */
export const viewAtBid = (review: MatchReview, round: number): PlayerView => bidViewOf(roundsOf(review).find((one) => one.round === round)!, clampSeat(review.seat));
export const viewAtMove = (review: MatchReview, index: number): PlayerView => viewOf(review.decisions[index]!, clampSeat(review.seat));

/** What the player's bid gave away against `other`, in points. 0 too where it is too little to tell from the search's own noise. */
export function lostToBid(review: MatchReview, round: number, other: number, effort = EFFORT_FOR_TWO): number {
  const { bid } = roundsOf(review).find((one) => one.round === round)!;
  const view = viewAtBid(review, round);
  const revealed = justOpened(review, { kind: "bid", round }).map(toRevealed);
  return lostBetween(clampSeat(review.seat), 1, effort.looks, (nth) => {
    const looked = lookAtBids(view, createSeededRng(`${review.matchId}:two:bid:${round}:${nth}`), { playouts: effort.bid, revealed });
    return [looked[bid]!, looked[other]!];
  });
}

/** The same for a tile. */
export function lostToMove(review: MatchReview, index: number, other: Move, effort = EFFORT_FOR_TWO): number {
  const decision = review.decisions[index]!;
  const view = viewAtMove(review, index);
  const two = { moves: [botMove(decision, decision.played), other], revealed: decision.revealed.map(toRevealed), playouts: effort.tile };
  return lostBetween(clampSeat(review.seat), differenceThatLasts(view), effort.looks, (nth) => lookAtMoves(view, createSeededRng(`${review.matchId}:two:${index}:${nth}`), two));
}

/** `look`: at what was chosen, then at the other. */
function lostBetween(seat: Seat, share: number, count: number, look: (nth: number) => Outlook[]): number {
  const looks = times(count, look);
  return lossOf(nearer(averageOf(looks), seat, share), 0, betterThan(0, looks, share));
}

/**
 * The search is asked once more, without the tiles just opened: only where there are such, and not in a first look. What it
 * would rather have then is told where it is not `best`, and by so much that it is not the search's own noise.
 */
function withoutEye(best: number, isAsked: boolean, bestWithout: () => number): { readonly withoutEye?: number } {
  const without = isAsked ? bestWithout() : best;
  return without === best ? {} : { withoutEye: without };
}

/** Which of the moves are compared deeply, and what each of the looks at them found. */
function compareDeeply(first: readonly Outlook[], played: number, { looks: count, tile, contenders }: typeof EFFORT, look: (nth: number, playouts: number, chosen: readonly number[]) => Outlook[]) {
  const deeply = (chosen: readonly number[]): Outlook[][] => times(count, (nth) => look(nth + 1, tile, chosen));
  const others = [...first.keys()].filter((one) => one !== played).sort((one, other) => leadOf(first[other]!, first[one]!));
  const chosen = [played, ...others.slice(0, contenders)];
  const looks = deeply(chosen);
  const compared = averageOf(looks);
  // One that looked good at first, but not good enough, may still be better than what is left of the best.
  const late = others.slice(contenders).filter((one) => leadOf(first[one]!, compared[bestOf(compared)]!) > 0);
  if (late.length === 0) return { chosen, looks };
  const added = deeply(late);
  return { chosen: [...chosen, ...late], looks: looks.map((one, nth) => [...one, ...added[nth]!]) };
}

/** Above 0: `one` is better than `other`. The place goes before the points where it is known, which it is of all or of none. */
const leadOf = (one: Outlook, other: Outlook): number => placeGained(one, other) || one.ahead - other.ahead;
const placeGained = (one: Outlook, other: Outlook): number => (other.place ?? 0) - (one.place ?? 0);

/** Of those that come to the same place as the best, the one with the most points. */
function bestOf(outlooks: readonly Outlook[]): number {
  const placeOf = (nth: number): number => outlooks[nth]!.place ?? 1;
  const first = Math.min(...[...outlooks.keys()].map(placeOf));
  return [...outlooks.keys()].filter((nth) => placeOf(nth) < first + LEAST_PLACE).reduce((best, nth) => (outlooks[nth]!.ahead > outlooks[best]!.ahead ? nth : best));
}

/**
 * The best of what was compared, where it is better than `chosen` by enough to tell from the search's own noise; else `chosen`
 * itself. Where the place is known it is the best for the place, and has to be better in points too: who gave up points for the
 * place lost none by it, and what is lost is told in points.
 */
function betterThan(chosen: number, looks: readonly (readonly Outlook[])[], share = 1): number {
  const best = bestOf(averageOf(looks));
  const isClear = (least: number, gained: (one: Outlook, other: Outlook) => number): boolean => {
    const gains = looks.map((look) => gained(look[best]!, look[chosen]!));
    const gain = mean(gains);
    const error = Math.sqrt(gains.reduce((sum, one) => sum + (one - gain) ** 2, 0) / Math.max(1, gains.length - 1) / gains.length);
    return gain * share >= least && gain > 2 * error;
  };
  const isBetter = isClear(LEAST_LOSS, (one, other) => one.ahead - other.ahead) && (looks[0]![best]!.place === undefined || isClear(LEAST_PLACE, placeGained));
  return isBetter ? best : chosen;
}

/** The same choices with only this `share` of the differences between them. */
export function nearer(outlooks: readonly Outlook[], seat: Seat, share: number): Outlook[] {
  const towards = (of: (one: Outlook) => number): ((one: Outlook) => number) => {
    const middle = mean(outlooks.map(of));
    return (one) => middle + share * (of(one) - middle);
  };
  const [points, ahead, makes] = [towards((one) => one.points), towards((one) => one.ahead), towards((one) => one.makes[seat])];
  return outlooks.map((one) => ({ ...one, points: points(one), ahead: ahead(one), makes: one.makes.map((made, other) => (other === seat ? makes(one) : made)) as SeatTuple<number> }));
}

const lossOf = (outlooks: readonly Outlook[], chosen: number, best: number): number => rounded(outlooks[best]!.ahead - outlooks[chosen]!.ahead, 10);

const prospect = ({ points, ahead, makes }: Outlook, seat: Seat): Prospect => ({ points: rounded(points, 10), ahead: rounded(ahead, 10), makesBid: rounded(makes[seat], 1000) });

export const moveProspect = (outlook: Outlook, seat: Seat): MoveProspect => ({ ...prospect(outlook, seat), takesTrick: rounded(outlook.winner[seat], 1000) });

/** Several looks at the same choices, as one. */
export function averageOf(looks: readonly (readonly Outlook[])[]): Outlook[] {
  return looks[0]!.map((_one, nth) => {
    const same = looks.map((look) => look[nth]!);
    const bySeat = (of: (one: Outlook) => SeatTuple<number>): SeatTuple<number> => [0, 1, 2, 3].map((seat) => mean(same.map((one) => of(one)[seat]!))) as SeatTuple<number>;
    return {
      points: mean(same.map(({ points }) => points)),
      ahead: mean(same.map(({ ahead }) => ahead)),
      makes: bySeat(({ makes }) => makes),
      winner: bySeat(({ winner }) => winner),
      holds: same[0]!.holds.map((_hold, tile) => mean(same.map(({ holds }) => holds[tile]!))),
      ...(same[0]!.place === undefined ? {} : { place: mean(same.map(({ place }) => place!)) })
    };
  });
}

/** What the player knew as they were to bid. */
function bidViewOf(facts: RoundFacts, seat: Seat): PlayerView {
  return assemblePlayerView({
    seat,
    hand: facts.dealt,
    bids: bidsKnown(facts, seat).map((bid) => bid ?? -1) as SeatTuple<number>,
    taken: [0, 0, 0, 0],
    dealerIndex: facts.lead,
    trickSource: { completedTricks: [], currentTrick: [], currentPlayerIndex: facts.lead }
  });
}

/** What the player knew at that decision, but for the tiles of others that they knew. */
export function viewOf({ hand, bids, tricksWon, table }: Omit<ReviewDecision, "played">, seat: Seat): PlayerView {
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

type KnownTile = ReviewDecision["revealed"][number];
const toRevealed = ({ seat, tile }: KnownTile): RevealedTile => ({ seat: clampSeat(seat), tile: toTileIndex(tile) });
export const botMove = ({ table }: Pick<ReviewDecision, "table">, move: ReviewDecision["played"]): Move => toBotMove({ playerIndex: 0, ...move }, table.length % 4 === 0);
const sameMove = (one: Move, other: Move): boolean => one.tile === other.tile && one.calledPip === other.calledPip;
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const times = <T>(count: number, make: (nth: number) => T): T[] => Array.from({ length: count }, (_none, nth) => make(nth));
