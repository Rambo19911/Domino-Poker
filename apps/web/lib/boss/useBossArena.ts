"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * The arena is open exactly when the address ends in this, as the cup's layer
 * is with its own: the system's Back closes it, a reload keeps it, a link can
 * open it, and a game started from it comes back to it.
 */
export const BOSS_ARENA_HASH = "#boss-arena";

/** Marks the history entry this module added, so closing knows it may go back over it. */
const OWN_ENTRY = "bossArena";

type HistoryPort = Pick<History, "state" | "pushState" | "replaceState" | "back">;
type LocationPort = Pick<Location, "hash" | "pathname" | "search">;

const isOpenAt = (location: Pick<Location, "hash">): boolean => location.hash === BOSS_ARENA_HASH;

export function enterBossArena(history: HistoryPort, location: LocationPort): void {
  if (!isOpenAt(location)) history.pushState({ [OWN_ENTRY]: true }, "", BOSS_ARENA_HASH);
}

/**
 * Closes by the arena's own control. An entry this module added is taken away
 * as Back would; an arena opened by its address has no entry to go back over,
 * so only the address is cleared.
 */
export function leaveBossArena(history: HistoryPort, location: LocationPort): void {
  if (!isOpenAt(location)) return;
  if (isOwnEntry(history.state)) {
    history.back();
  } else {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

function isOwnEntry(state: unknown): boolean {
  return typeof state === "object" && state !== null && (state as Record<string, unknown>)[OWN_ENTRY] === true;
}

export interface BossArenaState {
  readonly open: boolean;
  readonly enter: () => void;
  readonly leave: () => void;
}

/** Whether the arena is open. Lives above the lobby screen, which is gone while a game is played. */
export function useBossArena(): BossArenaState {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const follow = (): void => setOpen(isOpenAt(window.location));
    follow();
    window.addEventListener("popstate", follow);
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener("hashchange", follow);
    };
  }, []);

  const enter = useCallback((): void => {
    enterBossArena(window.history, window.location);
    setOpen(true);
  }, []);

  const leave = useCallback((): void => {
    leaveBossArena(window.history, window.location);
    setOpen(false);
  }, []);

  return { open, enter, leave };
}
