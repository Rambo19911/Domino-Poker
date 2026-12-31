"use client";

import type { league } from "@domino-poker/shared";
import { useEffect, useRef, useState } from "react";

import { useViewer } from "../friends/viewer";
import { useSwitches } from "../switches/useSwitches";
import { fetchRatingMove } from "./leagueApi";

/**
 * How the online game `match` has moved the player's rating; null: not known, or it has not. Asked once for each game, as
 * soon as it is over: the server waits until it has counted, and the winner is shown meanwhile. A guest has no rating, and
 * while the league is switched off nothing is asked.
 */
export function useRatingMove(match: string, isOver: boolean): league.RatingMove | null {
  const token = useViewer()?.token;
  const hasLeague = useSwitches().isOn("league");
  const [answer, setAnswer] = useState<{ readonly match: string; readonly move: league.RatingMove | null } | null>(null);
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!isOver || !hasLeague || token === undefined || asked.current === match) return;
    asked.current = match;
    void fetchRatingMove(match, token).then((move) => setAnswer({ match, move }));
  }, [match, isOver, hasLeague, token]);
  return answer?.match === match ? answer.move : null;
}
