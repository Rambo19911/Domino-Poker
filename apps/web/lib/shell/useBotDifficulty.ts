"use client";

import { useEffect, useState } from "react";

import { DEFAULT_DIFFICULTY, isBotDifficulty, type BotDifficulty } from "../bot/difficulty";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";

/** SP botu grūtība saglabāta `localStorage` (kā locale), lai izvēle pārdzīvo lapas pārlādes. */
const difficultyStorageKey = "domino-poker-difficulty";

export interface ShellDifficulty {
  readonly difficulty: BotDifficulty;
  readonly changeDifficulty: (next: BotDifficulty) => void;
}

/** The single-player bots' difficulty: the default until the device's kept choice is read. */
export function useBotDifficulty(): ShellDifficulty {
  const [difficulty, setDifficulty] = useState<BotDifficulty>(DEFAULT_DIFFICULTY);
  useEffect(() => {
    const storedDifficulty = readLocalStorage(difficultyStorageKey);
    if (storedDifficulty && isBotDifficulty(storedDifficulty)) {
      setDifficulty(storedDifficulty);
    }
  }, []);
  const changeDifficulty = (nextDifficulty: BotDifficulty) => {
    setDifficulty(nextDifficulty);
    writeLocalStorage(difficultyStorageKey, nextDifficulty);
  };
  return { difficulty, changeDifficulty };
}
