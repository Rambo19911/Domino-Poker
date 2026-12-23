import { useEffect, useRef } from "react";

import { getStandings, type GameState } from "@domino-poker/core";

import { HUMAN_SEAT, type SpTable } from "../sp/spTable";
import { keepSpReview, type SpReview } from "./spReviews";

/** Keeps a game against the computer for its review, once, as it ends. A game that is left is not kept. */
export function useSpReview(table: SpTable): void {
  const kept = useRef<GameState | null>(null);
  useEffect(() => {
    if (table.game.phase !== "gameEnd" || kept.current === table.game) return;
    kept.current = table.game;
    keepSpReview(finishedGame(table));
  }, [table]);
}

function finishedGame({ game, decisions }: SpTable): SpReview {
  const { players } = game;
  const [first, second, third, fourth] = players.map(({ name }) => name);
  return {
    finishedAt: Date.now(),
    placement: getStandings(game).indexOf(players[HUMAN_SEAT]!.id) + 1,
    review: {
      // Not `randomUUID`: a page that is not served over https has none.
      matchId: `sp-${crypto.getRandomValues(new Uint32Array(4)).join("-")}`,
      rounds: game.totalRounds,
      seat: HUMAN_SEAT,
      names: [first!, second!, third!, fourth!],
      decisions: [...decisions]
    }
  };
}
