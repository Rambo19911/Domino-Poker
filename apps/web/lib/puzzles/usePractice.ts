"use client";

import { puzzleIdSchema } from "@domino-poker/shared";
import { useCallback, useRef, useState } from "react";

import type { AuthResult } from "../auth/authApi";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { apiAnswerPractice, apiNextPractice } from "./puzzlesApi";
import type { AskedPuzzle } from "./puzzleView";

/** The last puzzle that was answered in practice: the next visit goes on after it. */
const PLACE_KEY = "domino-poker-practised";

const keptPlace = (): string | null => puzzleIdSchema.safeParse(readLocalStorage(PLACE_KEY)).data ?? null;

interface Shown {
  /** `null`: the player does not practise. */
  readonly puzzle: AskedPuzzle | null;
  /** The last question to the server brought nothing. */
  readonly hasFailed: boolean;
}
const NOTHING: Shown = { puzzle: null, hasFailed: false };

const afterAsking = (now: Shown, said: AuthResult<AskedPuzzle>): Shown => (said.ok ? { puzzle: said.data, hasFailed: false } : { ...now, hasFailed: true });

export interface Practice extends Shown {
  readonly next: () => Promise<void>;
  readonly choose: (choice: number) => Promise<void>;
  readonly leave: () => void;
}

/** Puzzles of past days, and those kept for practice, one after the other. `refresh`: asks for the day anew, which may be another one or switched off by now. */
export function usePractice(getToken: () => string | undefined, refresh: () => Promise<void>): Practice {
  const [shown, setShown] = useState(NOTHING);
  /** The number of the last question: the answer to an older one is not wanted any more. */
  const asked = useRef(0);
  const last = useRef<string | null>(null);

  const leave = useCallback((): void => {
    asked.current++;
    setShown(NOTHING);
  }, []);

  /** `null`: the answer has come too late. */
  const ask = async (question: (token: string) => Promise<AuthResult<AskedPuzzle>>): Promise<AuthResult<AskedPuzzle> | null> => {
    const token = getToken();
    if (token === undefined) return null;
    const id = ++asked.current;
    setShown((now) => ({ ...now, hasFailed: false }));
    const said = await question(token);
    if (id !== asked.current) return null;
    setShown((now) => afterAsking(now, said));
    if (!said.ok) void refresh();
    return said;
  };

  const next = async (): Promise<void> => void (await ask((token) => apiNextPractice(token, last.current ?? keptPlace())));

  const choose = async (choice: number): Promise<void> => {
    const { id } = shown.puzzle!;
    const said = await ask((token) => apiAnswerPractice(token, { id, choice }));
    if (said?.ok) {
      last.current = id;
      writeLocalStorage(PLACE_KEY, id);
    } else if (said?.error === "no_puzzle") {
      // It is one of the new day's.
      leave();
    }
  };

  return { ...shown, next, choose, leave };
}
