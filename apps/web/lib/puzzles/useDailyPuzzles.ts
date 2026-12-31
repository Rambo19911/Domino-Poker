"use client";

import type { AnswerPuzzle } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthResult } from "../auth/authApi";
import { apiAnswerPuzzle, apiPuzzleDay, type PuzzleAnswered, type PuzzleDay } from "./puzzlesApi";

/** How long to wait before the new day is asked for again, when the server did not answer. */
const RETRY_MS = 30_000;

interface Known {
  readonly day: PuzzleDay;
  /** The midnight at which the day is over, by the device's clock. */
  readonly endsAt: number;
  /** When to ask for the next day, by the same clock. */
  readonly askAt: number;
}

function knownOf(day: PuzzleDay): Known {
  const endsAt = Date.now() + day.endsAt - day.serverNow;
  return { day, endsAt, askAt: endsAt };
}

function afterAsking(now: Known | null, said: AuthResult<PuzzleDay>): Known | null {
  if (said.ok) return knownOf(said.data);
  return said.error === "switched_off" ? null : now;
}

/** At midnight the next day may have come before the answer. */
const afterAnswering = (now: Known | null, { day }: PuzzleAnswered): Known | null => (now?.day.day === day.day ? knownOf(day) : now);

/**
 * The account's puzzles of the day: asked for when an account comes, and when the day on the screen is over. `null`:
 * there are none, or nobody knows yet. `isAsked`: there is an account, and the puzzles are switched on.
 */
export function useDailyPuzzles(getToken: () => string | undefined, isAsked: boolean) {
  const [known, setKnown] = useState<Known | null>(null);
  /** The number of the last question: an older answer must not write over a newer one. */
  const asked = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const token = isAsked ? getToken() : undefined;
    const id = ++asked.current;
    if (token === undefined) return setKnown(null);
    const said = await apiPuzzleDay(token);
    if (id === asked.current) setKnown((now) => afterAsking(now, said));
  }, [getToken, isAsked]);

  useEffect(() => void refresh(), [refresh]);

  const askAgain = useCallback((): void => {
    setKnown((now) => now && { ...now, askAt: Date.now() + RETRY_MS });
    void refresh();
  }, [refresh]);
  useAt(known?.askAt, askAgain);

  /** `null`: nobody knows whether it was saved. What the server knows of the day is then asked for. */
  const answer = useCallback(
    async (sent: AnswerPuzzle): Promise<PuzzleAnswered | null> => {
      const token = getToken();
      if (token === undefined) return null;
      const said = await apiAnswerPuzzle(token, sent);
      if (!said.ok) {
        void refresh();
        return null;
      }
      asked.current++;
      setKnown((now) => afterAnswering(now, said.data));
      return said.data;
    },
    [getToken, refresh]
  );

  return { known, refresh, answer };
}

/** Calls `run` when that instant of the device's clock has come. */
function useAt(instant: number | undefined, run: () => void): void {
  useEffect(() => {
    if (instant === undefined) return undefined;
    const timer = setTimeout(run, Math.max(0, instant - Date.now()));
    return () => clearTimeout(timer);
  }, [instant, run]);
}
