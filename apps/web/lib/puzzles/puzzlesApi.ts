import type { AnswerPuzzle, PuzzleTotals } from "@domino-poker/shared";

import { jsonInit, requestJson, type AuthResult } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import type { DayPuzzle } from "./puzzleView";

/** `puzzleDaySchema` of `@domino-poker/shared`. */
export interface PuzzleDay {
  /** `yyyymmdd`, UTC. */
  readonly day: string;
  readonly serverNow: number;
  readonly endsAt: number;
  /** None: the server has no puzzles. */
  readonly puzzles: readonly DayPuzzle[];
  /** What the account has answered on all its days. */
  readonly totals: PuzzleTotals;
}

/** `puzzleAnsweredSchema` of `@domino-poker/shared`. */
export interface PuzzleAnswered {
  readonly day: PuzzleDay;
  readonly coins: number;
  readonly balance: number;
}

export const apiPuzzleDay = (token: string): Promise<AuthResult<PuzzleDay>> => requestJson<PuzzleDay>("/daily/puzzles", inTime(jsonInit("GET", undefined, token)));

/** Asked again for the same puzzle, the server tells its first answer and pays nothing more. */
export const apiAnswerPuzzle = (token: string, sent: AnswerPuzzle): Promise<AuthResult<PuzzleAnswered>> =>
  requestJson<PuzzleAnswered>("/daily/puzzles/answer", inTime(jsonInit("POST", sent, token)));
