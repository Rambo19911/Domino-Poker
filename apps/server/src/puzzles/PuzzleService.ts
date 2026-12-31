import { puzzleSchema, type Puzzle } from "@domino-poker/analyst/puzzleShape";
import { puzzleAnsweredSchema, puzzleDaySchema, type AnswerPuzzle, type PuzzleRefusal } from "@domino-poker/shared";
import type { z } from "zod";

import type { PuzzleStore } from "../storage/PuzzleStore.js";
import { DAY_MS, dayStartOf, utcDayKey } from "../time/utcDay.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";

/** What goes out. A solution is only in `answer`. */
export const daySchema = puzzleDaySchema(puzzleSchema.shape);
export const answeredSchema = puzzleAnsweredSchema(puzzleSchema.shape);
export type PuzzleDay = z.infer<typeof daySchema>;
export type PuzzleAnswered = z.infer<typeof answeredSchema>;

export interface PuzzleServiceOptions {
  readonly store: Pick<PuzzleStore, "day" | "choices" | "answer">;
  readonly clock: Clock;
}

/** The three puzzles of the day as one account may see them. */
export class PuzzleService {
  constructor(private readonly options: PuzzleServiceOptions) {}

  today(userId: string): Promise<PuzzleDay> {
    const now = this.options.clock();
    return this.view(userId, utcDayKey(now), now);
  }

  async answer(userId: string, sent: AnswerPuzzle): Promise<PuzzleAnswered | PuzzleRefusal> {
    const now = this.options.clock();
    const answered = await this.options.store.answer({ ...sent, userId }, now);
    return typeof answered === "string" ? answered : { ...answered, day: await this.view(userId, sent.day, now) };
  }

  private async view(userId: string, day: string, now: number): Promise<PuzzleDay> {
    const { store } = this.options;
    const [puzzles, choices] = [await store.day(day), await store.choices(userId, day)];
    return { day, serverNow: now, endsAt: dayStartOf(day) + DAY_MS, puzzles: puzzles.map((puzzle, n) => seen(puzzle, choices.get(n + 1))) };
  }
}

/** `choice`: `undefined` until the player has answered. */
function seen({ id, decision, options, best, reasons }: Puzzle, choice: number | undefined): PuzzleDay["puzzles"][number] {
  return { id, decision, answer: choice === undefined ? null : { choice, options, best, reasons } };
}
