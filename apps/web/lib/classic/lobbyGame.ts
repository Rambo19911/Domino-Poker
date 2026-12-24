"use client";

import { useEffect, useState } from "react";

import { FIVES_ON } from "../fives/fivesSwitch";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";

/** The game the lobby's centre shows: one value, so the coin can never show both or neither. */
export type LobbyGame = "poker" | "classic" | "fives";

/** The coin's games in the order it shows them; after the last comes the first again. */
export const LOBBY_GAMES: readonly LobbyGame[] = FIVES_ON ? ["poker", "classic", "fives"] : ["poker", "classic"];

/**
 * Whether the coin turns on and on, always the same way: with more games than it
 * has faces. Two games have a face each, and the coin turns there and back.
 */
export const COIN_GOES_ROUND = LOBBY_GAMES.length > 2;

/** Kept on the device like the bots' difficulty, so the coin is where the player left it. */
const gameStorageKey = "domino-poker-game";

const isLobbyGame = (value: string | null): value is LobbyGame => LOBBY_GAMES.includes(value as LobbyGame);

/** The game after this one in the coin's order. */
export const nextGame = (game: LobbyGame): LobbyGame => LOBBY_GAMES[(LOBBY_GAMES.indexOf(game) + 1) % LOBBY_GAMES.length]!;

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
