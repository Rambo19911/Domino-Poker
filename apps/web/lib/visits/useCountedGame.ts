import type { CountedGame } from "@domino-poker/shared";
import { useEffect, useRef } from "react";

import { visits } from "./countVisits";

/**
 * Counts the games of a table: one starts when the table first shows it under way, and is
 * finished when the same one is over. `nth` tells the games of a table apart, by identity;
 * `null`: the player plays none here (an empty table, or one only watched).
 */
export function useCountedGame(game: CountedGame, nth: unknown, isOver: boolean, count = visits.game): void {
  const seen = useRef<{ readonly nth: unknown; readonly isOver: boolean } | null>(null);
  useEffect(() => {
    const last = seen.current;
    const isSame = last !== null && last.nth === nth;
    seen.current = nth === null ? null : { nth, isOver };
    if (nth === null) return;
    if (isOver) {
      if (isSame && !last.isOver) count("finish", game);
    } else if (!isSame || last.isOver) {
      count("start", game);
    }
  }, [game, nth, isOver, count]);
}
