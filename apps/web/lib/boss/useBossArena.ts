"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The arena is open exactly when the address ends in this, as the cup's layer
 * is with its own: the system's Back closes it, a reload keeps it, a link can
 * open it, and a game started from it comes back to it.
 */
export const BOSS_ARENA_HASH = "#boss-arena";

/** Marks the history entry this module added, so closing knows it may go back over it. */
const OWN_ENTRY = "bossArena";
/** Marks the entry of a game against the bosses, over the arena's: Back takes it away, and the game can still ask whether to leave. */
const GAME_ENTRY = "bossGame";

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
  if (isMarked(history.state, OWN_ENTRY)) {
    history.back();
  } else {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

function isMarked(state: unknown, mark: string): boolean {
  return typeof state === "object" && state !== null && (state as Record<string, unknown>)[mark] === true;
}

const isAtGame = (): boolean => isMarked(window.history.state, GAME_ENTRY);

export interface BossArenaState {
  readonly open: boolean;
  readonly enter: () => void;
  readonly leave: () => void;
  /** A game against the bosses starts from the arena, and is left for it. */
  readonly enterGame: () => void;
  readonly leaveGame: () => void;
}

/** Whether the arena is open. Lives above the lobby screen, which is gone while a game is played. */
export function useBossArena(): BossArenaState {
  const [open, setOpen] = useState(false);
  const isPlaying = useRef(false);
  /** The step back over a game's entry is asked for, and has not come yet. */
  const isGoingBack = useRef(false);

  /** A game's entry is only there while the game is: a page loaded again, or gone forward, has none to show. */
  const dropGameEntry = useCallback((): void => {
    if (!isAtGame()) isGoingBack.current = false;
    else if (!isPlaying.current && !isGoingBack.current) {
      isGoingBack.current = true;
      window.history.back();
    }
  }, []);

  useEffect(() => {
    const follow = (): void => {
      setOpen(isOpenAt(window.location));
      dropGameEntry();
    };
    follow();
    window.addEventListener("popstate", follow);
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener("hashchange", follow);
    };
  }, [dropGameEntry]);

  const enter = useCallback((): void => {
    enterBossArena(window.history, window.location);
    setOpen(true);
  }, []);

  const leave = useCallback((): void => {
    leaveBossArena(window.history, window.location);
    setOpen(false);
  }, []);

  const enterGame = useCallback((): void => {
    isPlaying.current = true;
    if (!isAtGame()) window.history.pushState({ [GAME_ENTRY]: true }, "", BOSS_ARENA_HASH);
  }, []);

  const leaveGame = useCallback((): void => {
    isPlaying.current = false;
    dropGameEntry();
  }, [dropGameEntry]);

  return { open, enter, leave, enterGame, leaveGame };
}

/**
 * Back in a game against the bosses. `onBack` says whether the game goes on for now: the way
 * is then taken forward again to its entry, so the next Back is asked about too. A new entry
 * would not do: a browser's own Back passes by what a page adds without the player's touch.
 */
export function useBossGameBack(isBossGame: boolean, onBack: () => "stay" | "leave"): void {
  const ask = useRef(onBack);
  useEffect(() => void (ask.current = onBack));

  useEffect(() => {
    if (!isBossGame) return undefined;
    const answer = (): void => {
      if (!isAtGame() && ask.current() === "stay") window.history.forward();
    };
    window.addEventListener("popstate", answer);
    return () => window.removeEventListener("popstate", answer);
  }, [isBossGame]);
}
