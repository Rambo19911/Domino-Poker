"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A layer over the lobby is open exactly when the address ends in its hash: the system's Back
 * closes it, a reload keeps it, a link can open it, and a game started from it comes back to it.
 */

/** What marks the history entries of one layer, so that two layers never take each other's away. */
export interface LayerMarks {
  /** The entry the layer added as it opened, so closing knows it may go back over it. */
  readonly layer: string;
  /** The entry of a game over the layer's: Back takes it away, and the game can still ask whether to leave. */
  readonly game: string;
}

type HistoryPort = Pick<History, "state" | "pushState" | "replaceState" | "back">;
type LocationPort = Pick<Location, "hash" | "pathname" | "search">;

export function enterLayer(history: HistoryPort, location: LocationPort, hash: string, mark: string): void {
  if (location.hash !== hash) history.pushState({ [mark]: true }, "", hash);
}

/**
 * Closes by the layer's own control. An entry the layer added is taken away
 * as Back would; a layer opened by its address has no entry to go back over,
 * so only the address is cleared.
 */
export function leaveLayer(history: HistoryPort, location: LocationPort, hash: string, mark: string): void {
  if (location.hash !== hash) return;
  if (isMarked(history.state, mark)) {
    history.back();
  } else {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

function isMarked(state: unknown, mark: string): boolean {
  return typeof state === "object" && state !== null && (state as Record<string, unknown>)[mark] === true;
}

const isAt = (mark: string): boolean => isMarked(window.history.state, mark);

export interface LayerAddress {
  readonly open: boolean;
  readonly enter: () => void;
  readonly leave: () => void;
  /** A game starts from the layer, and is left for it. */
  readonly enterGame: () => void;
  readonly leaveGame: () => void;
}

/** Whether a layer is open. Lives above the lobby screen, which is gone while a game is played. */
export function useLayerAddress(hash: string, marks: LayerMarks): LayerAddress {
  const { layer, game } = marks;
  const [open, setOpen] = useState(false);
  const isPlaying = useRef(false);
  /** The step back over a game's entry is asked for, and has not come yet. */
  const isGoingBack = useRef(false);

  /** A game's entry is only there while the game is: a page loaded again, or gone forward, has none to show. */
  const dropGameEntry = useCallback((): void => {
    if (!isAt(game)) isGoingBack.current = false;
    else if (!isPlaying.current && !isGoingBack.current) {
      isGoingBack.current = true;
      window.history.back();
    }
  }, [game]);

  useEffect(() => {
    const follow = (): void => {
      setOpen(window.location.hash === hash);
      dropGameEntry();
    };
    follow();
    window.addEventListener("popstate", follow);
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("popstate", follow);
      window.removeEventListener("hashchange", follow);
    };
  }, [hash, dropGameEntry]);

  const enter = useCallback((): void => {
    enterLayer(window.history, window.location, hash, layer);
    // An entry a page adds is announced to nobody: this layer has to hear that it is open, and one that was open here that it is not.
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, [hash, layer]);

  const leave = useCallback((): void => {
    leaveLayer(window.history, window.location, hash, layer);
    setOpen(false);
  }, [hash, layer]);

  const enterGame = useCallback((): void => {
    isPlaying.current = true;
    if (!isAt(game)) window.history.pushState({ [game]: true }, "", hash);
  }, [hash, game]);

  const leaveGame = useCallback((): void => {
    isPlaying.current = false;
    dropGameEntry();
  }, [dropGameEntry]);

  return { open, enter, leave, enterGame, leaveGame };
}

/**
 * Back in a game that was started from a layer; `mark` is the mark of its entry. `onBack` says whether
 * the game goes on for now: the way is then taken forward again to its entry, so the next Back is asked
 * about too. A new entry would not do: a browser's own Back passes by what a page adds without the
 * player's touch.
 */
export function useGameBack(mark: string, isPlayed: boolean, onBack: () => "stay" | "leave"): void {
  const ask = useRef(onBack);
  useEffect(() => void (ask.current = onBack));

  useEffect(() => {
    if (!isPlayed) return undefined;
    const answer = (): void => {
      if (!isAt(mark) && ask.current() === "stay") window.history.forward();
    };
    window.addEventListener("popstate", answer);
    return () => window.removeEventListener("popstate", answer);
  }, [mark, isPlayed]);
}
