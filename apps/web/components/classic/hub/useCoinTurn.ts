"use client";

import { useEffect, useState } from "react";

import { otherGame, type LobbyGame } from "../../../lib/classic/lobbyGame";
import type { LobbyClassic } from "../../../lib/shell/useClassicStack";

/** How long after a flip the coin is edge-on: the lobby's words change behind it then. */
export const COIN_EDGE_MS = 380;

const lessMotion = (): boolean => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/**
 * The game the lobby's words and controls are for. It follows the coin: after a
 * flip it stays the game that was shown until the coin is edge-on, so the wheel
 * never says one game while its controls start the other. A choice kept on the
 * device is no flip and shows at once; so does a flip for a player who asked
 * for less motion, whose coin does not turn.
 */
export function useCoinTurn(classic: LobbyClassic | null): LobbyGame {
  const game = classic?.game ?? "poker";
  const flips = classic?.flips ?? 0;
  const [turned, setTurned] = useState(flips);
  const turns = !lessMotion();
  useEffect(() => {
    if (turned === flips) return;
    const timer = window.setTimeout(() => setTurned(flips), turns ? COIN_EDGE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [turned, flips, turns]);
  // Each flip not yet shown turns the game once: an even number of them is the coin's own game.
  return turns && (flips - turned) % 2 !== 0 ? otherGame(game) : game;
}
