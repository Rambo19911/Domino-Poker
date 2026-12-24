"use client";

import { useEffect, useRef, useState } from "react";

import { lessMotion } from "../../../lib/effects/motion";
import { COIN_GOES_ROUND, type LobbyGame } from "../../../lib/classic/lobbyGame";
import type { LobbyClassic } from "../../../lib/shell/useClassicStack";

/** How long after a flip the coin is edge-on: the lobby's words change behind it then. */
export const COIN_EDGE_MS = 380;

/**
 * The game the lobby's words and controls are for. It follows the coin: after a
 * flip it stays the game that was shown until the coin is edge-on, so the wheel
 * never says one game while its controls start the other. A choice kept on the
 * device is no flip and shows at once; so does a flip for a player who asked
 * for less motion, whose coin does not turn.
 */
export function useCoinTurn({ game, flips }: Pick<LobbyClassic, "game" | "flips">): LobbyGame {
  const [shown, setShown] = useState({ game, flips });
  // No flip brought this game: it is simply there, and the next flip starts from it.
  if (shown.flips === flips && shown.game !== game) setShown({ game, flips });
  const latest = useRef(shown);
  useEffect(() => {
    latest.current = { game, flips };
  }, [game, flips]);
  // A flip in the middle of a turn sends a coin of two games back, and its edge comes anew;
  // a coin that goes round turns on to the edge it was on its way to.
  const turning = shown.flips === flips ? null : COIN_GOES_ROUND ? "on" : flips;
  useEffect(() => {
    if (turning === null) return;
    const timer = window.setTimeout(() => setShown(latest.current), COIN_EDGE_MS);
    return () => window.clearTimeout(timer);
  }, [turning]);
  return lessMotion() ? game : shown.game;
}
