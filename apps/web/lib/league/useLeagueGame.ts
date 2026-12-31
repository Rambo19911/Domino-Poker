"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { useLiveConnection } from "../live/LiveConnection";
import { NO_GAME, type LeagueState, type OtherTable } from "./gameState";
import { LeagueGame } from "./LeagueGame";

export interface LeagueSeat {
  readonly state: LeagueState;
  /** What the player does there; null: they are not at the table, or it is not known yet who they are. */
  readonly game: LeagueGame | null;
}

const NOBODY = { get: () => NO_GAME, subscribe: () => () => undefined };

/**
 * The player is at the league's table for as long as `isAt`. `onAway` is told when they can not stay: they sit at another
 * table, to which they go, or nobody is signed in.
 */
export function useLeagueGame(isAt: boolean, { status, token }: Pick<UseAuthUser, "status" | "token">, onAway: (to: OtherTable | null) => void): LeagueSeat {
  const connection = useLiveConnection();
  const [game, setGame] = useState<LeagueGame | null>(null);
  useEffect(() => {
    if (!isAt || connection === null || token === null) return;
    const mine = new LeagueGame(connection);
    setGame(mine);
    return () => {
      mine.leave();
      setGame(null);
    };
  }, [isAt, connection, token]);
  const { subscribe, get } = game ?? NOBODY;
  const state = useSyncExternalStore(subscribe, get, get);

  const away = useRef(onAway);
  away.current = onAway;
  const { otherTable } = state;
  // Who has a token is asked for in vain while the server restarts, and is somebody all the same.
  const isNobody = token === null && status !== "loading";
  useEffect(() => {
    if (isAt && (otherTable !== null || isNobody)) away.current(otherTable);
  }, [isAt, otherTable, isNobody]);
  return { state, game };
}
