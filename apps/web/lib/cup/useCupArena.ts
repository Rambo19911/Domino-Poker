"use client";

import { useCallback, useEffect, useState } from "react";

import { arenaIsOpen, enterArena, leaveArena } from "./arenaHistory";

/**
 * Whether the cup's arena is open. Lives above the lobby screen, and follows
 * the address: see `arenaHistory`.
 */
export function useCupArena(): { readonly open: boolean; readonly enter: () => void; readonly leave: () => void } {
  const [open, setOpen] = useState(false);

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
    setOpen(true);
  }, []);

  const leave = useCallback((): void => {
    leaveArena(window.history, window.location);
    setOpen(false);
  }, []);

  return { open, enter, leave };
}
