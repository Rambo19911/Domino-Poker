"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { effectsAllowed } from "../effects/motion";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import { OPENS_MS } from "./useFlights";

/** Something that has happened and that each member is shown once, on whichever device they look first. */
export interface OnceNews {
  /** Where this tab keeps what it has shown last of this kind. */
  readonly memory: string;
  /** What it is, with whose it is: another name is another thing to be shown. */
  readonly name: string;
  /** The server has not heard yet that it was seen. */
  readonly isNew: boolean;
  /** Something else is shown first, or it could not be seen now. */
  readonly isHeld: boolean;
  /** So many milliseconds it still has to wait, asked when nothing holds it any more. */
  readonly waits?: () => number;
  readonly show: () => void;
  /** Lets the server hear of it. */
  readonly tell: () => unknown;
}

export interface Once {
  /** It will be shown in a moment. */
  readonly isDue: boolean;
  /** The name of what this tab has shown last. */
  readonly last: string | null;
}

const NOW = (): number => 0;

/**
 * Shows it as soon as the screen has opened and is looked at. The server hears of it at the same moment, so a page that is closed
 * in the middle does not show it again; and if it has not heard, for the line was broken or the page was loaded anew, it is told
 * again the next time, and nothing is shown.
 */
export function useOnce({ memory, name, isNew, isHeld, waits = NOW, show, tell }: OnceNews): Once {
  const [last, setLast] = useState(() => readSessionStorage(memory));
  const isDue = isNew && name !== last;
  useWhenSeen(isDue && !isHeld ? name : null, waits, () => {
    show();
    writeSessionStorage(memory, name);
    setLast(name);
  });
  useTelling(isNew && name === last ? name : null, tell);
  return { isDue, last };
}

/** Calls `tell` once for each `name`. */
function useTelling(name: string | null, tell: () => unknown): void {
  const now = useEffectEvent(tell);
  useEffect(() => {
    if (name !== null) void now();
  }, [name]);
}

/** Calls `show` for each `name` when it has waited, the screen has opened and is looked at. */
function useWhenSeen(name: string | null, waits: () => number, show: () => void): void {
  const [opensAt] = useState(() => performance.now() + (effectsAllowed() ? OPENS_MS : 0));
  const come = useEffectEvent(show);
  const longs = useEffectEvent(waits);
  useEffect(() => {
    if (name === null) return undefined;
    let isTime = false;
    const look = (): void => {
      if (isTime && !document.hidden) come();
    };
    const timer = setTimeout(() => {
      isTime = true;
      look();
    }, Math.max(opensAt - performance.now(), longs()));
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [name, opensAt]);
}
