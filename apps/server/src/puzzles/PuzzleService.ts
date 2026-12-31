import { puzzleSchema, type Puzzle } from "@domino-poker/analyst/puzzleShape";
import { practicePuzzleSchema, PUZZLE_CONFIG, puzzleAnsweredSchema, puzzleDaySchema, type AnswerPractice, type AnswerPuzzle, type PuzzleRefusal, type PuzzleTally } from "@domino-poker/shared";
import type { z } from "zod";

import type { PuzzleStore } from "../storage/PuzzleStore.js";
import { DAY_MS, dayStartOf, utcDayKey } from "../time/utcDay.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/** What goes out. A solution is only in `answer`. */
export const daySchema = puzzleDaySchema(puzzleSchema.shape);
export const answeredSchema = puzzleAnsweredSchema(puzzleSchema.shape);
export const practiceSchema = practicePuzzleSchema(puzzleSchema.shape);
export type PuzzleDay = z.infer<typeof daySchema>;
export type PuzzleAnswered = z.infer<typeof answeredSchema>;
export type PracticePuzzle = z.infer<typeof practiceSchema>;

export interface PuzzleServiceOptions {
  readonly store: Pick<PuzzleStore, "day" | "choices" | "answer" | "totals" | "foundBy" | "nextToPractise" | "findToPractise">;
  readonly clock: Clock;
  /** The account has as many right as a title takes. It may be told so again. */
  readonly onTitle: (userId: string) => void;
}

/** The three puzzles of the day as one account may see them, and those for practice. */
export class PuzzleService {
  constructor(private readonly options: PuzzleServiceOptions) {}

  today(userId: string): Promise<PuzzleDay> {
    const now = this.options.clock();
    return this.view(userId, utcDayKey(now), now);
  }

  async answer(userId: string, sent: AnswerPuzzle): Promise<PuzzleAnswered | PuzzleRefusal> {
    const now = this.options.clock();
    const answered = await this.options.store.answer({ ...sent, userId }, now);
    if (typeof answered === "string") return answered;
    const day = await this.view(userId, sent.day, now);
    if (day.totals.right === PUZZLE_CONFIG.titleAt) this.options.onTitle(userId);
    return { ...answered, day };
  }

  /** `after`: the one before it, or `null`. */
  async nextToPractise(after: string | null): Promise<PracticePuzzle | PuzzleRefusal> {
    const puzzle = await this.options.store.nextToPractise(after, utcDayKey(this.options.clock()));
    return puzzle === undefined ? "no_puzzle" : { ...questionOf(puzzle), answer: null };
  }

  /** Written down nowhere: it may be asked again, with another choice too. */
  async practise({ id, choice }: AnswerPractice): Promise<PracticePuzzle | PuzzleRefusal> {
    const puzzle = await this.options.store.findToPractise(id, utcDayKey(this.options.clock()));
    if (puzzle === undefined) return "no_puzzle";
    return choice < puzzle.decision.legal.length ? { ...questionOf(puzzle), answer: solutionOf(puzzle, choice) } : "no_move";
  }

  private async view(userId: string, day: string, now: number): Promise<PuzzleDay> {
    const { store } = this.options;
    const [puzzles, choices] = [await store.day(day), await store.choices(userId, day)];
    const found = await store.foundBy(puzzles.filter((_, n) => choices.has(n + 1)).map(({ id }) => id));
    return {
      day,
      serverNow: now,
      endsAt: dayStartOf(day) + DAY_MS,
      puzzles: puzzles.map((puzzle, n) => seen(puzzle, choices.get(n + 1), found)),
      totals: await store.totals(userId)
    };
  }
}

const questionOf = ({ id, decision }: Puzzle) => ({ id, decision });
const solutionOf = ({ options, best, reasons }: Puzzle, choice: number) => ({ choice, options, best, reasons });

/** `choice`: `undefined` until the player has answered. `found`: by the id of a puzzle that they have. */
function seen(puzzle: Puzzle, choice: number | undefined, found: ReadonlyMap<string, PuzzleTally>): PuzzleDay["puzzles"][number] {
  return { ...questionOf(puzzle), answer: choice === undefined ? null : { ...solutionOf(puzzle, choice), found: found.get(puzzle.id)! } };
}
