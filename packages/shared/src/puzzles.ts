import { z } from "zod";

import { moment } from "./social/reading.js";

/** The numbers of the daily puzzles. Their coins are `PUZZLE_COINS`. */
export const PUZZLE_CONFIG = {
  /** New ones a day, the same for everybody. */
  aDay: 3,
  /** A position becomes a puzzle when the mistake in it cost so many points, ... */
  leastLoss: 8,
  /** ... so many searches, each on its own, name the same best move, ... */
  searches: 3,
  /** ... and that move is so many points better than the second best. */
  leastLead: 2,
  /** So many right answers to puzzles of the days bring a title. */
  titleAt: 100
} as const;

/** `yyyymmdd`, UTC. */
const day = z.string().regex(/^\d{8}$/u);

/** The parts of a puzzle, as `puzzleSchema.shape` of `@domino-poker/analyst/puzzleShape` has them. */
interface PuzzleParts {
  readonly id: z.ZodType;
  readonly decision: z.ZodType;
  readonly options: z.ZodType;
  readonly best: z.ZodType;
  readonly reasons: z.ZodType;
}

const count = z.int().nonnegative();
/** So many answers, and so many of them right. */
const tally = z.object({ answered: count, right: count });
export type PuzzleTally = z.infer<typeof tally>;
/** `bestRun`: the most days in a row with every puzzle right. */
const totals = tally.extend({ bestRun: count });
export type PuzzleTotals = z.infer<typeof totals>;

/**
 * The puzzles of the day, for accounts alone. All with a bearer token.
 *
 *   GET  /daily/puzzles          `puzzleDaySchema`: today's
 *   POST /daily/puzzles/answer   `answerPuzzleSchema`   `puzzleAnsweredSchema`
 *
 * What is refused comes as `{ error }`: 409 with one of `PUZZLE_REFUSALS`, 503 `switched_off`, 429 `rate_limited`,
 * 401 `unauthorized`, 400 `invalid_input`.
 *
 * The server sends its answers through these, so what is not named here never leaves it: the solution is in `answer`, and
 * nowhere else.
 */
export const puzzleDaySchema = <Parts extends PuzzleParts>({ id, decision, options, best, reasons }: Parts) =>
  z.object({
    day,
    serverNow: moment,
    /** The midnight at which the day is over. */
    endsAt: moment,
    /** In their order, `PUZZLE_CONFIG.aDay` of them. None: the server has no puzzles, and there is nothing to show. */
    puzzles: z.array(
      z.object({
        id,
        decision,
        /**
         * `null` until the player has chosen. `choice`: the place of their move among the `legal` ones; it is right when it is `best`.
         * `found`: of all who have answered it, the player too.
         */
        answer: z.object({ choice: count, options, best, reasons, found: tally }).nullable()
      })
    ),
    /** What the account has answered on all its days. */
    totals
  });

/** The day of the puzzle that was answered, and what this answer has paid: the coins come with the last one, once. `balance`: what is in the purse now. */
export const puzzleAnsweredSchema = <Parts extends PuzzleParts>(parts: Parts) =>
  z.object({ day: puzzleDaySchema(parts), coins: count, balance: z.int() });

/** `nth`: 1 for the first puzzle of the day. Sent again, also with another `choice`, the first answer holds. */
export const answerPuzzleSchema = z.strictObject({ day, nth: z.int().min(1).max(PUZZLE_CONFIG.aDay), choice: count });
export type AnswerPuzzle = z.infer<typeof answerPuzzleSchema>;

/**
 * `day_over`: only today's can be answered. `no_puzzle`: the day has none. `no_move`: the puzzle has no such move.
 * `gone`: the account was deleted meanwhile.
 */
export const PUZZLE_REFUSALS = ["day_over", "no_puzzle", "no_move", "gone"] as const;
export type PuzzleRefusal = (typeof PUZZLE_REFUSALS)[number];
