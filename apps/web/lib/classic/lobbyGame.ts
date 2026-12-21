"use client";

import { useEffect, useState } from "react";

import { readLocalStorage, writeLocalStorage } from "../safeStorage";

/** The game the lobby's centre shows: one value, so the coin can never show both or neither. */
export type LobbyGame = "poker" | "classic";

const GAMES: readonly LobbyGame[] = ["poker", "classic"];

/** Kept on the device like the bots' difficulty, so the coin is where the player left it. */
const gameStorageKey = "domino-poker-game";

const isLobbyGame = (value: string | null): value is LobbyGame => GAMES.includes(value as LobbyGame);

export const otherGame = (game: LobbyGame): LobbyGame => (game === "poker" ? "classic" : "poker");

export interface LobbyGameChoice {
  readonly game: LobbyGame;
  readonly choose: (game: LobbyGame) => void;
}

/**
 * The lobby's game: Domino Poker until the device's kept choice is read.
 * Without Classic's switch it is always Domino Poker and nothing is read or kept.
 */
export function useLobbyGame(on: boolean): LobbyGameChoice {
  const [game, setGame] = useState<LobbyGame>("poker");
  useEffect(() => {
    if (!on) return;
    const kept = readLocalStorage(gameStorageKey);
    if (isLobbyGame(kept)) setGame(kept);
  }, [on]);
  const choose = (next: LobbyGame) => {
    setGame(next);
    writeLocalStorage(gameStorageKey, next);
  };
  return { game: on ? game : "poker", choose };
}
