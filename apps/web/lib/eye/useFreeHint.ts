"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A tile opened with Crystal Eye in the turn in which the Sage gave a hint: they did not know it. What they said is taken
 * away (`onOpened`), and in that turn the player may ask once more for nothing. `opened`: how many tiles this page has seen
 * opened; `turn`: the name of the turn that goes on.
 */
export function useFreeHint(opened: number, turn: string | undefined, onOpened: () => void): {
  readonly isFree: boolean;
  /** A hint was counted in that turn. */
  readonly paidIn: (turn: string | undefined) => void;
  /** The free one is asked for. */
  readonly spend: () => void;
} {
  const paid = useRef<string | null>(null);
  const [freeIn, setFreeIn] = useState<string | null>(null);
  const takeAway = useRef(onOpened);
  takeAway.current = onOpened;
  useEffect(() => {
    // It is another number as well when one of them is played: the turn the hint was counted in is over by then.
    takeAway.current();
    setFreeIn(paid.current);
  }, [opened]);
  return {
    isFree: freeIn === turn,
    paidIn: useCallback((at) => void (paid.current = at ?? null), []),
    spend: useCallback(() => setFreeIn(null), [])
  };
}
