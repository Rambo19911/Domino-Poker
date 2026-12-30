import { isAce, isTrump, tileEquals, type DominoTile } from "@domino-poker/core";
import type { MatchReview, ReviewDecision, ReviewRound } from "@domino-poker/shared";

import { eyeTilesOf, type BidAnalysis, type Choice, type GameAnalysis, type Grade, type MoveAnalysis, type ReviewMove, type RoundAnalysis } from "./gameAnalysis.ts";
import { biddingPlace, trickTaker } from "./rounds.ts";

/** What the review's window shows of a `GameAnalysis`: numbers, tiles and names of things, no texts. */

/** A choice that is worth a word. One that cost next to nothing is a good one, and is nowhere counted as a loss. */
export const isFault = (grade: Grade | null | undefined): boolean => grade === "inaccurate" || grade === "mistake";
/** What a choice cost, in whole points. Rounded here and nowhere later, so that all the sums shown add up. */
export const lossOf = (found: BidAnalysis | MoveAnalysis | null): number => (found !== null && isFault(found.grade) ? Math.round(found.loss) : 0);

export interface RoundRow {
  readonly round: number;
  readonly bid: number;
  /** `null`: the end was not written down. */
  readonly end: RoundAnalysis["end"];
  readonly inBids: number;
  readonly inTiles: number;
  readonly lost: number;
}

/**
 * What the game comes to in one sentence.
 * `tilesOnly`: nobody wrote down who made the bids, so none is judged, and there is nothing to lay the tiles beside;
 * `perfect`: every choice was the best; `clean`: none cost anything worth a word;
 * `weakTiles`: worse tiles than usual cost more than all the player's choices;
 * else where most was lost.
 */
export type Summary = "tilesOnly" | "perfect" | "clean" | "weakTiles" | "bids" | "tiles" | "both";

export interface Verdict {
  readonly summary: Summary;
  readonly lost: number;
  readonly inBids: number;
  readonly inTiles: number;
  /** In a clean game, all the crumbs together. */
  readonly nearly: number;
  readonly good: number;
  readonly choices: number;
  readonly tiles: "weak" | "usual" | "strong";
  /** By how many points a round, whichever way. */
  readonly tilesBy: number;
  readonly areBidsKnown: boolean;
  readonly worst: { readonly choice: Choice; readonly loss: number } | null;
  readonly rounds: readonly RoundRow[];
}

/** Of a game's tiles as a whole less than this many points a round is chance like any other. */
const TILES_FROM = 3;
/** The part that holds this much of what was lost is where it was lost. */
const MOST = 0.65;

export function verdictOf(review: MatchReview, analysis: GameAnalysis): Verdict {
  const rounds = analysis.rounds.map(rowOf);
  const [inBids, inTiles] = [sum(rounds.map((one) => one.inBids)), sum(rounds.map((one) => one.inTiles))];
  const grades = analysis.rounds.flatMap(({ bidding, moves }) => [bidding?.grade ?? [], ...moves.map(({ found }) => found?.grade ?? [])].flat());
  const luck = analysis.luck ?? 0;
  const lost = inBids + inTiles;
  const areBidsKnown = review.playedRounds !== undefined && review.playedRounds.length > 0;
  return {
    summary: !areBidsKnown ? "tilesOnly" : summaryOf({ grades, lost, inBids, inTiles, tilesCost: -luck * rounds.length, areWeak: luck <= -TILES_FROM }),
    lost,
    inBids,
    inTiles,
    nearly: Math.round(analysis.lostInBids + analysis.lostInMoves),
    good: grades.filter((grade) => !isFault(grade)).length,
    choices: grades.length,
    tiles: Math.abs(luck) < TILES_FROM ? "usual" : luck < 0 ? "weak" : "strong",
    tilesBy: Math.round(Math.abs(luck)),
    areBidsKnown,
    worst: worstOf(analysis),
    rounds
  };
}

function summaryOf({ grades, lost, inBids, inTiles, tilesCost, areWeak }: { readonly grades: readonly Grade[]; readonly lost: number; readonly inBids: number; readonly inTiles: number; readonly tilesCost: number; readonly areWeak: boolean }): Summary {
  if (areWeak && tilesCost > lost) return "weakTiles";
  if (grades.every((grade) => grade === "best")) return "perfect";
  if (lost === 0) return "clean";
  if (inBids >= MOST * lost) return "bids";
  return inTiles >= MOST * lost ? "tiles" : "both";
}

function rowOf({ round, bid, end, bidding, moves }: RoundAnalysis): RoundRow {
  const [inBids, inTiles] = [lossOf(bidding), sum(moves.map(({ found }) => lossOf(found)))];
  return { round, bid, end, inBids, inTiles, lost: inBids + inTiles };
}

function worstOf({ rounds }: GameAnalysis): Verdict["worst"] {
  const faults = rounds.flatMap((one) => (one.deciding === null ? [] : [{ choice: one.deciding, loss: lossOf(foundOf(one, one.deciding)) }]));
  return faults.sort((one, other) => other.loss - one.loss)[0] ?? null;
}

export const foundOf = ({ bidding, moves }: RoundAnalysis, choice: Choice): BidAnalysis | MoveAnalysis | null =>
  choice.kind === "bid" ? bidding : (moves.find(({ index }) => index === choice.index)?.found ?? null);

/** The numbers of the rounds, those that cost the most first. */
export const worstFirst = (rounds: readonly RoundRow[]): number[] => [...rounds].sort((one, other) => other.lost - one.lost || one.round - other.round).map(({ round }) => round);

export interface TrickView {
  /** 1 to 7. */
  readonly trick: number;
  readonly plays: ReviewRound["plays"];
  /** `null`: it is not known how the trick went on. */
  readonly winner: number | null;
  /** The player's own choice in it; `null`: the clock or a bot made it. */
  readonly own: RoundAnalysis["moves"][number] | null;
}

/** The tricks of a round, as far as they were written down. */
export function tricksOf({ decisions, playedRounds, seat }: MatchReview, { round, moves }: Pick<RoundAnalysis, "round" | "moves">): TrickView[] {
  const last = decisions.filter((one) => one.round === round).at(-1)!;
  const whole = playedRounds?.find((one) => one.round === round)?.plays;
  const plays = whole ?? [...last.table, { seat, ...last.played }];
  return Array.from({ length: Math.ceil(plays.length / 4) }, (_none, nth) => {
    const four = plays.slice(nth * 4, nth * 4 + 4);
    return { trick: nth + 1, plays: four, winner: four.length === 4 ? trickTaker(four) : null, own: moves.find(({ trick }) => trick === nth + 1) ?? null };
  });
}

/** The four in the order they bid, with what the player knew of it. Who leads the first trick bids last. */
export function biddingOrder(round: Pick<RoundAnalysis, "lead" | "bid" | "known">, seat: number): readonly { readonly seat: number; readonly bid: number | null; readonly leads: boolean }[] {
  return [0, 1, 2, 3]
    .sort((one, other) => biddingPlace(round, one) - biddingPlace(round, other))
    .map((one) => ({ seat: one, bid: one === seat ? round.bid : round.known[one]!, leads: one === round.lead }));
}

/** How many tricks somebody bid, and how many of them they had. */
export interface BidView {
  readonly bid: number;
  readonly taken: number;
}

/** What the player was after: `needs` tricks for the bid; `none`, for the bid was made; `any`, for the bid was 0, passed, or out of reach. */
export type Aim = "needs" | "none" | "any";

/** The table at the moment of one choice, as the player saw it. */
export interface TableView {
  /** What the trick asked for; `null`: the player was the one to lead it. */
  readonly asked: "trump" | number | null;
  readonly own: BidView;
  readonly aim: Aim;
  /** From the player's left on. */
  readonly others: readonly OtherView[];
}

export interface OtherView extends BidView {
  readonly seat: number;
  /** The tiles of theirs that lay face up for everybody. */
  readonly revealed: readonly DominoTile[];
  /** Those the player's team had opened with Crystal Eye: nobody else saw them. */
  readonly opened: readonly DominoTile[];
}

export function tableOf(review: MatchReview, index: number): TableView {
  const { seat } = review;
  const { round, table, trick, bids, tricksWon, revealed } = review.decisions[index]!;
  const eyeTiles = eyeTilesOf(review, round);
  const isOpened = (tile: DominoTile): boolean => eyeTiles.some((one) => tileEquals(one.tile, tile));
  const own = { bid: bids[seat]!, taken: tricksWon[seat]! };
  return {
    asked: askedBy(table[table.length - (table.length % 4)]),
    own,
    aim: aimOf(own, 8 - trick),
    others: [1, 2, 3].map((after) => {
      const one = (seat + after) % 4;
      const known = revealed.filter((tile) => tile.seat === one).map(({ tile }) => tile);
      return { seat: one, bid: bids[one]!, taken: tricksWon[one]!, revealed: known.filter((tile) => !isOpened(tile)), opened: known.filter(isOpened) };
    })
  };
}

function aimOf({ bid, taken }: BidView, tricksLeft: number): Aim {
  if (bid === 0 || taken > bid || bid - taken > tricksLeft) return "any";
  return taken === bid ? "none" : "needs";
}

function askedBy(lead: ReviewMove | undefined): TableView["asked"] {
  if (lead === undefined) return null;
  if (isTrump(lead.tile)) return "trump";
  return lead.declaredNumber ?? lead.tile.side1;
}

/** One way to play a tile, and what it brings. */
export interface TileChoice {
  /** The number it is called by, where the tile alone does not say it. */
  readonly number: number | null;
  readonly points: number;
  readonly makesBid: number;
  readonly isPlayed: boolean;
  readonly isBest: boolean;
}

export interface HeldTile {
  readonly tile: DominoTile;
  /** None: the rules did not allow it. Of two numbers a tile can be called by, the better one, and the one it was called by. */
  readonly choices: readonly TileChoice[];
}

/** The player's hand at one choice. `found`: `null` for a tile the rules forced. */
export function handOf({ decisions }: MatchReview, found: MoveAnalysis | null, index: number): HeldTile[] {
  const { hand, legal } = decisions[index]!;
  return hand.map((tile) => ({ tile, choices: found === null ? [] : choicesWith(tile, legal, found) }));
}

function choicesWith(tile: DominoTile, legal: ReviewDecision["legal"], { options, played, best }: MoveAnalysis): TileChoice[] {
  const ways = legal.flatMap((move, nth) => (tileEquals(move.tile, tile) ? [{ nth, ahead: options[nth]!.ahead, choice: { number: calledNumber(move), points: options[nth]!.points, makesBid: options[nth]!.makesBid, isPlayed: nth === played, isBest: nth === best } }] : []));
  const [better, ...rest] = ways.sort((one, other) => Number(other.choice.isBest) - Number(one.choice.isBest) || other.ahead - one.ahead);
  return better === undefined ? [] : [better, ...rest.filter(({ choice }) => choice.isPlayed)].map(({ choice }) => choice);
}

/** The number a tile was called by, where the tile alone does not say it. */
export function calledNumber({ tile, declaredNumber }: ReviewMove): number | null {
  return declaredNumber === undefined || isTrump(tile) || (isAce(tile) && tile.side1 === tile.side2) ? null : declaredNumber;
}

const sum = (values: readonly number[]): number => values.reduce((all, one) => all + one, 0);
