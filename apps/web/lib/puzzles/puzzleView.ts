import type { Position, Puzzle } from "@domino-poker/analyst/puzzleShape";
import { tileEquals, tileKey, type DominoTile } from "@domino-poker/core";
import type { MatchReview, PuzzleTally } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { MoveAnalysis, ReviewMove } from "../review/gameAnalysis";
import { calledNumber, handOf, tableOf, type BidView, type TableView } from "../review/gameView";
import { moveWords, type Words } from "../review/reasonText";

/** What the screen of a puzzle shows. A puzzle is one choice of a round, so it is read as a review of that choice alone. */

/** The solution, and which of the `legal` moves the player has chosen. */
export interface PuzzleAnswer extends Pick<Puzzle, "options" | "best" | "reasons"> {
  readonly choice: number;
}

/** One puzzle as the server tells it (`practicePuzzleSchema`): without its solution until the player has chosen. */
export interface AskedPuzzle extends Pick<Puzzle, "id" | "decision"> {
  readonly answer: PuzzleAnswer | null;
}

export interface DayAnswer extends PuzzleAnswer {
  /** Of all who have answered it, the player too. */
  readonly found: PuzzleTally;
}

/** One of the day's three (`puzzleDaySchema`). */
export interface DayPuzzle extends AskedPuzzle {
  readonly answer: DayAnswer | null;
}

/** Where the player sits. The seats go on to the left. */
const OWN = 0;

const reviewOf = (decision: Position, choice = 0): MatchReview => ({ matchId: "puzzle", rounds: decision.round, seat: OWN, names: [null, null, null, null], decisions: [{ ...decision, played: decision.legal[choice]! }] });

/** `choice` beside the best; `reasons`: why it is worse. */
const comparedWith = ({ options, best }: PuzzleAnswer, choice: number, reasons: MoveAnalysis["reasons"]): MoveAnalysis => ({
  index: 0,
  depth: "deep",
  options,
  played: choice,
  best,
  loss: options[best]!.ahead - options[choice]!.ahead,
  grade: choice === best ? "best" : "mistake",
  reasons
});

export const isRight = ({ choice, best }: PuzzleAnswer): boolean => choice === best;

/** Why the tile that was chosen is worse; of the best one, what it is better at than the strongest of the other tiles. `names`: by seat. */
export function reasonsOf(decision: Position, answer: PuzzleAnswer, names: readonly string[], locale: Locale): Words[] {
  const { choice, reasons } = answer;
  // The reasons of the second are told to who has chosen it: "your tile". Beside the best only the numbers speak.
  const found = isRight(answer) ? comparedWith(answer, secondOf(decision, answer), []) : comparedWith(answer, choice, reasons[choice]!);
  return moveWords(reviewOf(decision, found.played), found, names, locale);
}

function secondOf({ legal }: Position, { options, best }: PuzzleAnswer): number {
  const others = [...legal.keys()].filter((nth) => !tileEquals(legal[nth]!.tile, legal[best]!.tile));
  return others.reduce((one, other) => (options[other]!.ahead > options[one]!.ahead ? other : one));
}

/** The best tile, and the number it is called by where the tile alone does not say it. */
export function bestMove({ legal }: Position, { best }: PuzzleAnswer): { readonly tile: DominoTile; readonly number: number | null } {
  const move = legal[best]!;
  return { tile: move.tile, number: calledNumber(move) };
}

/** Of somebody at the table, in the order of play. */
export interface PlaceView extends BidView {
  readonly seat: number;
  readonly isOwn: boolean;
  /** `null`: they are still to play. */
  readonly move: ReviewMove | null;
}

export interface TrickNow {
  readonly asked: TableView["asked"];
  readonly own: BidView;
  readonly places: readonly PlaceView[];
}

export function trickOf(decision: Position): TrickNow {
  const { asked, own, others } = tableOf(reviewOf(decision), 0);
  const { table } = decision;
  const trick = table.slice(table.length - (table.length % 4));
  const lead = trick[0]?.seat ?? OWN;
  const places = [0, 1, 2, 3].map((after): PlaceView => {
    const seat = (lead + after) % 4;
    const { bid, taken } = others.find((one) => one.seat === seat) ?? own;
    return { seat, bid, taken, isOwn: seat === OWN, move: trick.find((one) => one.seat === seat) ?? null };
  });
  return { asked, own, places };
}

export interface HeldTile {
  readonly tile: DominoTile;
  /** By which of the `legal` moves it can be played, and the number it is called by there. None: the rules do not allow it. */
  readonly ways: readonly { readonly choice: number; readonly number: number | null }[];
}

export const heldTiles = ({ hand, legal }: Position): HeldTile[] =>
  hand.map((tile) => ({ tile, ways: legal.flatMap((move, choice) => (tileEquals(move.tile, tile) ? [{ choice, number: calledNumber(move) }] : [])) }));

/** A tile on its column once the answer is told. */
export interface ToldTile {
  readonly key: string;
  readonly tile: DominoTile;
  readonly number: number | null;
  readonly points: number;
  readonly isOwn: boolean;
  readonly isBest: boolean;
}

/** The tiles one could have chosen, in the order of the hand. One that was called by its worse number stands twice, once by each. */
export function toldTiles(decision: Position, answer: PuzzleAnswer): ToldTile[] {
  const found = comparedWith(answer, answer.choice, []);
  return handOf(reviewOf(decision, answer.choice), found, 0).flatMap(({ tile, choices }) =>
    choices.map(({ number, points, isPlayed, isBest }) => ({ key: isPlayed || choices.length === 1 ? tileKey(tile) : `${tileKey(tile)} too`, tile, number, points, isOwn: isPlayed, isBest })).sort((one, other) => one.number! - other.number!)
  );
}
