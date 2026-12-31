"use client";

import type { UseAuthUser } from "../auth/useAuthUser";
import { useKnown } from "../friends/latestAnswer";
import { useSwitches } from "../switches/useSwitches";
import { myLeague } from "./useLeague";

/** The player's level in the league, for what is loaded ahead; `null`: it is not known; `undefined`: they have no league, for they have no account or it is switched off. */
export function useLeagueAhead({ status, token }: Pick<UseAuthUser, "status" | "token">): number | null | undefined {
  const { isSettled, isOn } = useSwitches();
  const said = useKnown(myLeague, token);
  if (status !== "authenticated" || !isSettled || !isOn("league")) return undefined;
  return said?.status === "open" ? said.level : null;
}
