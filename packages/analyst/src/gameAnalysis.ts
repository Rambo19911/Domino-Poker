import { tileEquals, type DominoTile } from "@domino-poker/core";
import type { MatchReview, ReviewDecision, ReviewEyeTile } from "@domino-poker/shared";

import { bidsKnown, roundsOf, type RoundFacts } from "./rounds.ts";

/**
 * What the Match Analyst finds in a finished game: numbers and reasons, no texts and none of the search,
 * so the page can use it freely. Everything is told from what the player knew at that moment.
 *
 * Points that are lost or gained are counted beside the mean of the three others: a trick that spoils
 * somebody's bid is worth more than its own points.
 */

/**
 * Goes up when the search comes to other findings than before, or what is written of them changes: the server judges the games
 * of the week anew then, and what a browser has kept is not read.
 */
export const REVIEW_ENGINE_VERSION = 2;

export type ReviewMove = ReviewDecision["played"];

/** `best`: nothing was better, or by too little to tell; `good`: hardly anything lost. */
export type Grade = "best" | "good" | "inaccurate" | "mistake";

/** What one way to go on brings, on average, when the round is played on well. */
export interface Prospect {
  /** The player's own points in the round. */
  readonly points: number;
  /** The same beside the mean of the others. */
  readonly ahead: number;
  /** How often the bid is made, 0 to 1. */
  readonly makesBid: number;
}

export interface MoveProspect extends Prospect {
  /** How often the tile takes the trick at hand, 0 to 1. */
  readonly takesTrick: number;
}

/** `quick`: a first look, that a `deep` one will replace. */
export type Depth = "quick" | "deep";

/** The player's bid in a round, beside the others they could have made. */
export interface BidAnalysis {
  readonly round: number;
  readonly depth: Depth;
  /** What each bid brings with this hand, 0 to 7. */
  readonly options: readonly Prospect[];
  readonly bid: number;
  /** The same as `bid` where nothing was better by enough to tell. */
  readonly best: number;
  /**
   * What would have been better than `best` without the tiles just opened with Crystal Eye. Missing where they
   * changed nothing, where there were none, and in a first look.
   */
  readonly withoutEye?: number;
  /** How much more `best` brings. 0 where the bid is not judged. */
  readonly loss: number;
  /** `null`: not judged, for it is not known to be the player's own. The round's `bidBy` tells why. */
  readonly grade: Grade | null;
  readonly reasons: readonly BidReason[];
  /** What the tiles were worth: `ahead` with the best bid, and with the usual hand in the same place in the bidding. */
  readonly hand: { readonly worth: number; readonly usual: number };
}

/** A tile the player chose, beside the others the rules allowed. */
export interface MoveAnalysis {
  /** Which of the game's `decisions`. */
  readonly index: number;
  readonly depth: Depth;
  /** For each of the decision's `legal` moves, in that order. */
  readonly options: readonly MoveProspect[];
  /** Which of them was played, and which was best: the same where nothing was better by enough to tell. */
  readonly played: number;
  readonly best: number;
  /** As with a bid, and one of the `legal` moves too. */
  readonly withoutEye?: number;
  readonly loss: number;
  readonly grade: Grade;
  readonly reasons: readonly MoveReason[];
}

/** Why the bid was too high or too low: at most two. */
export type BidReason =
  /** `tiles`: trumps and doubles that look like tricks, and here take one only so often (`holds`, 0 to 1). */
  | { readonly kind: "seldomHold"; readonly tiles: readonly DominoTile[]; readonly holds: number }
  /** `tiles` that take a trick nearly always, and more of them than were bid. */
  | { readonly kind: "sureTiles"; readonly tiles: readonly DominoTile[]; readonly holds: number }
  /** The bid is made only so often (0 to 1), the better one so often. */
  | { readonly kind: "seldomMade"; readonly makes: number; readonly bestMakes: number }
  /** With a bid of 0 each trick is worth 5 to the player, and this many are taken on average. */
  | { readonly kind: "zeroPays"; readonly tricks: number };

/** Why a tile was worse than the best one: at most two, the most telling first. */
export type MoveReason =
  /** The right tile, called by the wrong one of its two numbers. */
  | { readonly kind: "otherNumber"; readonly number: number; readonly better: number }
  /** A trump went where `lower` does the same. `took`: it took the trick, else it was lost under a higher one. */
  | { readonly kind: "trumpWasted"; readonly trump: DominoTile; readonly lower: DominoTile; readonly took: boolean }
  /** `ace` was not led, though it goes round this often. */
  | { readonly kind: "aceNotLed"; readonly ace: DominoTile; readonly holds: number }
  /** `ace` was led, though it goes round only this often. */
  | { readonly kind: "aceLedInVain"; readonly ace: DominoTile; readonly holds: number }
  /** A trick worth 5 was left lying: there was no bid to spoil any more, or it was 0. Never of a lost bid of 7. */
  | { readonly kind: "freeTrickMissed"; readonly because: "bidZero" | "bidPassed" | "bidLost"; readonly holds: number }
  /** A trick the bid still needed was left lying. `needed`: how many were missing. */
  | { readonly kind: "neededTrickMissed"; readonly needed: number; readonly holds: number }
  /** The bid was made already, and the tile takes one more this often. */
  | { readonly kind: "extraTrickTaken"; readonly holds: number }
  /** The bid was made already, and `tile` could have been got rid of without a trick. */
  | { readonly kind: "dangerousTileKept"; readonly tile: DominoTile }
  /**
   * `seat` needed `needed` more, and makes its bid this often after the tile (0 to 1), and so often after the best one.
   * `withTrick`: by being given this very trick, which it did take.
   */
  | { readonly kind: "opponentHelped"; readonly seat: number; readonly needed: number; readonly withTrick: boolean; readonly makes: number; readonly bestMakes: number }
  /** Led, though this many unseen tiles take it, and only `better` of them the best one. */
  | { readonly kind: "easyToBeat"; readonly beaters: number; readonly better: number }
  /** The tile takes this trick, but is worth more later in the round. */
  | { readonly kind: "spentTooEarly"; readonly tile: DominoTile };

/** All that has been found so far, in any order. */
export interface Findings {
  readonly bids: readonly BidAnalysis[];
  readonly moves: readonly MoveAnalysis[];
}

/** One choice that can be looked at. A tile the rules forced is none. */
export type Choice = { readonly kind: "bid"; readonly round: number } | { readonly kind: "move"; readonly index: number };

export interface RoundAnalysis extends RoundFacts {
  /** The bids the player knew as they made theirs, by seat; `null`: not made yet. */
  readonly known: readonly (number | null)[];
  /** `null`: not looked at yet. */
  readonly bidding: BidAnalysis | null;
  /** The player's tiles in order: which decision, and what was found; `null`: not looked at yet. */
  readonly moves: readonly { readonly index: number; readonly trick: number; readonly isForced: boolean; readonly found: MoveAnalysis | null }[];
  readonly lostInBid: number;
  readonly lostInMoves: number;
  /** The choice that cost the most; `null`: none cost anything worth a word. */
  readonly deciding: Choice | null;
}

export interface GameAnalysis {
  readonly rounds: readonly RoundAnalysis[];
  readonly lostInBids: number;
  readonly lostInMoves: number;
  /** Of all the player's choices, how many were the best or a good one, 0 to 1. `null`: nothing was looked at yet. */
  readonly precision: number | null;
  /** How much better the player's tiles were than the usual ones, in points a round; below 0 worse. `null`: not known yet. */
  readonly luck: number | null;
}

/** The choices there are to look at in a game. */
export function choicesOf(review: MatchReview): Choice[] {
  return [
    ...roundsOf(review).map(({ round }) => ({ kind: "bid", round }) as const),
    ...review.decisions.flatMap(({ legal }, index) => (legal.length > 1 ? [{ kind: "move", index } as const] : []))
  ];
}

/** What Crystal Eye showed the player in a round. */
export const eyeTilesOf = ({ playedRounds }: MatchReview, round: number): readonly ReviewEyeTile[] => playedRounds?.find((one) => one.round === round)?.eyeTiles ?? [];

/**
 * The tiles opened with Crystal Eye that the player first knew at this choice: those before their bid, or those
 * since their last turn. One that was opened later, or played before they came to choose, is not among them.
 */
export function justOpened(review: MatchReview, choice: Choice): readonly ReviewEyeTile[] {
  if (choice.kind === "bid") return eyeTilesOf(review, choice.round).filter(({ after }) => after === null);
  const { round, table, revealed: known } = review.decisions[choice.index]!;
  const lastTurn = table.map((play) => play.seat).lastIndexOf(review.seat);
  return eyeTilesOf(review, round).filter(({ after, tile }) => after !== null && after > lastTurn && known.some((one) => tileEquals(one.tile, tile)));
}

/** The whole game, put together from what has been found in it so far. */
export function analyseGame(review: MatchReview, { bids, moves }: Findings): GameAnalysis {
  const bidOf = new Map(bids.map((one) => [one.round, one]));
  const moveAt = new Map(moves.map((one) => [one.index, one]));
  const rounds = roundsOf(review).map((facts): RoundAnalysis => {
    const bidding = bidOf.get(facts.round) ?? null;
    const own = review.decisions.flatMap(({ round, trick, legal }, index) => (round === facts.round ? [{ index, trick, isForced: legal.length === 1, found: moveAt.get(index) ?? null }] : []));
    return {
      ...facts,
      known: bidsKnown(facts, review.seat),
      bidding,
      moves: own,
      lostInBid: bidding?.loss ?? 0,
      lostInMoves: total(own.map(({ found }) => found?.loss ?? 0)),
      deciding: decidingOf(bidding, own.flatMap(({ found }) => found ?? []))
    };
  });
  const grades = [...bids, ...moves].flatMap(({ grade }) => grade ?? []);
  return {
    rounds,
    lostInBids: total(rounds.map(({ lostInBid }) => lostInBid)),
    lostInMoves: total(rounds.map(({ lostInMoves }) => lostInMoves)),
    precision: grades.length === 0 ? null : grades.filter((grade) => !isLoss(grade)).length / grades.length,
    luck: bids.length === 0 ? null : rounded(total(bids.map(({ hand }) => hand.worth - hand.usual)) / bids.length, 10)
  };
}

function decidingOf(bidding: BidAnalysis | null, moves: readonly MoveAnalysis[]): Choice | null {
  const choices = [
    ...(bidding === null ? [] : [{ choice: { kind: "bid", round: bidding.round } as const, ...bidding }]),
    ...moves.map((found) => ({ choice: { kind: "move", index: found.index } as const, ...found }))
  ].filter(({ grade }) => isLoss(grade));
  return choices.sort((one, other) => other.loss - one.loss)[0]?.choice ?? null;
}

export function gradeOf(loss: number): Grade {
  if (loss === 0) return "best";
  if (loss < GOOD_BELOW) return "good";
  return loss < MISTAKE_FROM ? "inaccurate" : "mistake";
}

/** In points: a trick is worth 5 and more, a bid made some 15 for each trick of it. */
const GOOD_BELOW = 2;
const MISTAKE_FROM = 5;

const isLoss = (grade: Grade | null): boolean => grade === "inaccurate" || grade === "mistake";
const total = (values: readonly number[]): number => rounded(values.reduce((sum, value) => sum + value, 0), 10);
export const rounded = (value: number, parts: number): number => Math.round(value * parts) / parts;
