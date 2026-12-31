"use client";

import type { league } from "@domino-poker/shared";
import { useEffect } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { useKnown } from "../friends/latestAnswer";
import { loadClip, picturesMove } from "../live/clips";
import { useSwitches } from "../switches/useSwitches";
import { TOP_PICTURES } from "./leaguePictures";
import { myLeague } from "./useLeague";
import { isFirstTop } from "./useWeekEnd";

/**
 * The player's level in the league, for what is loaded ahead; `null`: it is not known; `undefined`: they have no league, for they have
 * no account or it is switched off.
 */
export function useLeagueAhead({ status, token }: Pick<UseAuthUser, "status" | "token">): number | null | undefined {
  const { isSettled, isOn } = useSwitches();
  const said = useKnown(myLeague, token);
  useTopAhead(said);
  if (status !== "authenticated" || !isSettled || !isOn("league")) return undefined;
  return said?.status === "open" ? said.level : null;
}

/** The scene of the first time on the highest level waits for its pictures, so they are asked for as soon as it is known that it comes. */
function useTopAhead(me: league.MyLeague | null): void {
  const isToCome = me?.status === "open" && me.closed !== null && isFirstTop(me.closed);
  useEffect(() => {
    if (isToCome && picturesMove()) TOP_PICTURES.forEach((path) => void loadClip(path));
  }, [isToCome]);
}
