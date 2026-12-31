import { REVIEW_ENGINE_VERSION, type MoveReason } from "@domino-poker/analyst/gameAnalysis";
import { puzzleSchema, tilesToChoose, type Puzzle } from "@domino-poker/analyst/puzzleShape";
import { PUZZLE_CONFIG } from "@domino-poker/shared";
import { z } from "zod";

import type { PuzzleStore, StockPuzzle } from "../storage/PuzzleStore.js";

/** A stock of puzzles on its way from the file `scripts/puzzles.mjs` makes to the days. No error of these quotes a puzzle. */

/** What went wrong, in words that may be shown: they hold nothing of a puzzle. */
export class StockError extends Error {}

/** The first days: whoever meets the puzzles there shall like them. */
const FIRST_WEEK = 7 * PUZZLE_CONFIG.aDay;
/** So there is a tile that looks sure on most of these days, and not always in the same place. */
const TRAP_EVERY = PUZZLE_CONFIG.aDay + 1;

const tells = (puzzle: Puzzle, kind: MoveReason["kind"]): boolean => puzzle.reasons.some((told) => told.some((reason) => reason.kind === kind));
/** All that can be told of the wrong tiles is that another player gains by them: true, but nobody learns much from it. */
const tellsLittle = ({ reasons }: Puzzle): boolean => reasons.every((told) => told.every(({ kind }) => kind === "opponentHelped"));

/** So far ahead one is looked for that is unlike the two before it. Further, and a rare kind would be used up long before the end. */
const LOOK_AHEAD = 12;

/** What a player notices when it comes again and again. */
const TRAITS: readonly ((puzzle: Puzzle) => string | number)[] = [({ decision }) => (decision.table.length % 4 > 0 ? "answer" : "lead"), ({ decision }) => tilesToChoose(decision)];

/** `made` in the order in which it is to be added: so many for the days first, and all others for practice. */
export function arrangeStock(made: readonly Puzzle[], days: number): StockPuzzle[] {
  const good = made.filter((puzzle) => !tellsLittle(puzzle));
  if (good.length < days) throw new StockError(`Only ${good.length} of ${made.length} are good enough for a day, and ${days} are wanted.`);
  const inOrder = spread(good, firstWeek(spread(good)));
  return [...inOrder.map((puzzle, n) => ({ puzzle, practice: n >= days })), ...made.filter(tellsLittle).map((puzzle) => ({ puzzle, practice: true }))];
}

function firstWeek(puzzles: readonly Puzzle[]): readonly Puzzle[] {
  const left = puzzles.filter(({ decision }) => tilesToChoose(decision) > 2);
  const week: Puzzle[] = [];
  while (week.length < FIRST_WEEK && left.length > 0) {
    const isTrap = week.length % TRAP_EVERY === 0;
    const wished = left.filter((puzzle) => tells(puzzle, "aceLedInVain") === isTrap);
    week.push(takeNext(left, wished.length > 0 ? wished : left, week));
  }
  return week;
}

/** All of them after `first`, each kind from the beginning to the end, and as few as can be that are alike three times in a row. */
function spread(puzzles: readonly Puzzle[], first: readonly Puzzle[] = []): readonly Puzzle[] {
  const kinds = new Map<string, Puzzle[]>();
  for (const puzzle of puzzles.filter((one) => !first.includes(one))) {
    const kind = TRAITS.map((trait) => trait(puzzle)).join();
    kinds.set(kind, [...(kinds.get(kind) ?? []), puzzle]);
  }
  const left = [...kinds.values()]
    .flatMap((kind) => kind.map((puzzle, n) => ({ puzzle, at: (n + 0.5) / kind.length })))
    .sort((one, other) => one.at - other.at)
    .map(({ puzzle }) => puzzle);
  const inOrder = [...first];
  while (left.length > 0) inOrder.push(takeNext(left, left.slice(0, LOOK_AHEAD), inOrder));
  return inOrder;
}

/** Takes out of `left` the first of `wished` that is the least like the two before it. */
function takeNext(left: Puzzle[], wished: readonly Puzzle[], before: readonly Puzzle[]): Puzzle {
  const lastTwo = before.slice(-2);
  const alike = (puzzle: Puzzle): number => TRAITS.filter((trait) => lastTwo.every((one) => trait(one) === trait(puzzle))).length;
  const next = wished.reduce((one, other) => (alike(other) < alike(one) ? other : one));
  left.splice(left.indexOf(next), 1);
  return next;
}

const stockPuzzleSchema: z.ZodType<StockPuzzle> = z.strictObject({ practice: z.boolean(), puzzle: puzzleSchema });

export const stockText = (stock: readonly StockPuzzle[]): string => stock.map((one) => `${JSON.stringify(one)}\n`).join("");
export const readStock = (text: string): StockPuzzle[] => linesOf(text, stockPuzzleSchema, "a puzzle of a stock");
/** What `scripts/puzzles.mjs` has written. */
export const readPuzzles = (text: string): Puzzle[] => linesOf(text, puzzleSchema, "a puzzle");

function linesOf<Line>(text: string, shape: z.ZodType<Line>, what: string): Line[] {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  if (lines.length === 0) throw new StockError("There is no puzzle in the file.");
  return lines.map((line, n) => {
    try {
      return shape.parse(JSON.parse(line));
    } catch {
      // Without its cause: that quotes the line.
      throw new StockError(`Line ${n + 1} is not ${what}.`);
    }
  });
}

/** Adds what is not there yet; all of the file or, if one line of it is wrong, nothing. */
export async function bringStock(text: string, puzzles: Pick<PuzzleStore, "add">, now: number): Promise<{ readonly brought: number; readonly added: number }> {
  const stock = readStock(text);
  return { brought: stock.length, added: await puzzles.add(stock, REVIEW_ENGINE_VERSION, now) };
}
