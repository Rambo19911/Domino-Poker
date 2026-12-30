import { useEffect, useRef, useState } from "react";

import { getStandings } from "@domino-poker/core";

import { apiMe } from "../auth/authApi";
import { HUMAN_SEAT, type SpTable } from "../sp/spTable";
import { keepSpReview, type SpReview } from "./spReviews";

/**
 * Keeps a game against the computer for its review, once, as it ends, and gives it to the window with
 * the result; `null` before that. A game that is left is not kept.
 */
export function useSpReview(table: SpTable, isAuthed: boolean, getToken: (() => string | undefined) | undefined): SpReview | null {
  const isKept = useRef(false);
  const [ended, setEnded] = useState<SpReview | null>(null);
  useEffect(() => {
    if (table.game.phase !== "gameEnd") {
      setEnded(null);
      return;
    }
    // The table is another one when the player's name comes after the end.
    if (isKept.current) return;
    isKept.current = true;
    const game = finishedGame(table);
    setEnded(game);
    if (!isAuthed) return keepSpReview(game);
    // The browser is shared by whoever uses it: a game that nobody can be named for is not kept.
    void accountOf(getToken?.()).then((account) => {
      if (account !== undefined) keepSpReview(game, account);
    });
  }, [table, isAuthed, getToken]);
  return ended;
}

async function accountOf(token: string | undefined): Promise<string | undefined> {
  if (token === undefined) return undefined;
  const answer = await apiMe(token);
  return answer.ok ? answer.data.user.publicKey : undefined;
}

function finishedGame({ game, decisions, playedRounds }: SpTable): SpReview {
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
      decisions: [...decisions],
      playedRounds: [...playedRounds]
    }
  };
}
