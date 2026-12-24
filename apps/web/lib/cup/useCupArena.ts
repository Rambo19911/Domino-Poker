"use client";

import { useCallback, useEffect, useState } from "react";

import { arenaIsOpen, enterArena, leaveArena } from "./arenaHistory";

export type CupTab = "overview" | "tables" | "players" | "champions" | "rules";

export interface CupArenaState {
  readonly open: boolean;
  readonly enter: () => void;
  readonly leave: () => void;
  /** The arena's page: kept here, so coming back from a table lands on the page left. */
  readonly tab: CupTab;
  readonly setTab: (tab: CupTab) => void;
}

/**
 * Whether the cup's arena is open, and on which page. Lives above the lobby
 * screen, and follows the address: see `arenaHistory`.
 */
export function useCupArena(): CupArenaState {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<CupTab>("overview");

  useEffect(() => {
    const follow = (): void => setOpen(arenaIsOpen(window.location));
    follow();
    window.addEventListener("popstate", follow);
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener("hashchange", follow);
    };
  }, []);

  const enter = useCallback((): void => {
    enterArena(window.history, window.location);
    // An entry a page adds is announced to nobody: a layer that was open here has to hear that it is not.
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, []);

  const leave = useCallback((): void => {
    leaveArena(window.history, window.location);
    setOpen(false);
  }, []);

  return { open, enter, leave, tab, setTab };
}
