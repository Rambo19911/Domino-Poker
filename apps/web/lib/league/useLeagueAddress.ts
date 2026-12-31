"use client";

import { useState } from "react";

import { useGameBack, useLayerAddress } from "../shell/useLayerAddress";
import { LEAGUE_HASH, LEAGUE_MARKS } from "./brand";

/** Whether the league's window is open over the lobby, and the way from it to the table and back. */
export interface LeagueAddress {
  readonly open: boolean;
  readonly enter: () => void;
  readonly leave: () => void;
  readonly enterGame: () => void;
  readonly leaveGame: () => void;
}

/** `onBack`: the player goes back in the browser while they are at the table they went to from the window. Nothing is lost by that: the game waits. */
export function useLeagueAddress(onBack: () => void): LeagueAddress {
  const { open, enter, leave, enterGame, leaveGame } = useLayerAddress(LEAGUE_HASH, LEAGUE_MARKS);
  // Not at a table a page has come back to by itself: it has no entry of its own to go back over.
  const [isGone, setIsGone] = useState(false);
  useGameBack(LEAGUE_MARKS.game, isGone, () => {
    onBack();
    return "leave";
  });
  return {
    open,
    enter,
    leave,
    enterGame: () => {
      setIsGone(true);
      enterGame();
    },
    leaveGame: () => {
      setIsGone(false);
      leaveGame();
    }
  };
}
