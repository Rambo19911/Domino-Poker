"use client";

import { useCallback, useEffect, useRef } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { CUP_ON } from "../cup/cupSwitch";
import { useCup, type UseCup } from "../cup/useCup";
import { useCupArena, type CupArenaState } from "../cup/useCupArena";
import { useCupTable, type CupTableApi } from "../cup/table/useCupTable";
import { useLiveConnection } from "../live/LiveConnection";

export interface CupStack {
  readonly cupArena: CupArenaState;
  readonly cup: UseCup;
  readonly cupTable: CupTableApi;
  /** A cup table is shown in place of the lobby screen. */
  readonly atCupTable: boolean;
}

/**
 * The Weekly Cup above the screens: one copy of the cup (the lobby screen
 * unmounts when a game starts), asked for only while the lobby is shown; its
 * arena; and its tables, the player's own and the one watched, shown over the
 * lobby screen. Coming back from a table lands in the cup's arena.
 */
export function useCupStack(auth: UseAuthUser, lobby: boolean): CupStack {
  const cupArena = useCupArena();
  const cup = useCup({ enabled: CUP_ON, auth, lobby, arenaOpen: cupArena.open });
  const connection = useLiveConnection();
  const playHere = useCallback(() => connection?.retry(), [connection]);
  const cupTable = useCupTable(cup, auth.status === "loading" ? null : `${auth.status}:${auth.user?.id ?? ""}`, playHere);
  useBackToArena(cupTable.state.shown !== null, cupArena);
  return { cupArena, cup, cupTable, atCupTable: lobby && cupTable.screen.kind !== "none" };
}

/** When a shown table goes away, the arena opens, unless it already is. */
function useBackToArena(tableShown: boolean, cupArena: CupArenaState): void {
  const wasAtTable = useRef(tableShown);
  const enterArena = cupArena.enter;
  useEffect(() => {
    if (wasAtTable.current && !tableShown && !cupArena.open) enterArena();
    wasAtTable.current = tableShown;
  }, [tableShown, cupArena.open, enterArena]);
}
