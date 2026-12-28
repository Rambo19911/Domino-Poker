"use client";

import type { FriendLists } from "@domino-poker/shared";
import { useEffect, useRef, useState } from "react";

/** After the hand has been still for so long, the list may move. */
const STILL_MS = 1_000;

/**
 * Whether the hand is at work on a list: a row that jumps away between the look and the press is a press on somebody
 * else, so nothing in it moves meanwhile. `hand`: for the element whose rows are to keep still.
 */
export function useSteadyHand() {
  const [isBusy, setIsBusy] = useState(false);
  const isDown = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const moved = (): void => {
    setIsBusy(true);
    clearTimeout(timer.current);
    if (!isDown.current) timer.current = setTimeout(() => setIsBusy(false), STILL_MS);
  };
  const press = (down: boolean) => (): void => {
    isDown.current = down;
    moved();
  };
  const hand = { onPointerDown: press(true), onPointerUp: press(false), onPointerCancel: press(false), onPointerLeave: press(false), onPointerMove: moved, onScroll: moved };
  return { isBusy, hand };
}

/** The order in which a list is shown that changes while it is looked at: the one that is `wanted`, but not while the hand `isBusy` on it. Whoever comes meanwhile stands at the end. */
export function useSteadyOrder<T extends { readonly u: string }>(wanted: readonly T[], isBusy: boolean): readonly T[] {
  const before = useRef<readonly T[]>([]);
  const shown = isBusy ? inOrderOf(before.current, wanted) : wanted;
  useEffect(() => {
    before.current = shown;
  }, [shown]);
  return shown;
}

function inOrderOf<T extends { readonly u: string }>(before: readonly T[], wanted: readonly T[]): readonly T[] {
  const place = new Map(before.map(({ u }, nth) => [u, nth]));
  const placeOf = ({ u }: T): number => place.get(u) ?? before.length;
  return [...wanted].sort((a, b) => placeOf(a) - placeOf(b));
}

/**
 * The lists as buttons that follow from them show them: while the hand `isBusy` there they stay as they were, for one that
 * becomes another between the look and the press does what nobody wanted.
 */
export function useSteadyLists(lists: FriendLists | null, isBusy: boolean): FriendLists | null {
  const [held, setHeld] = useState(lists);
  const shown = isBusy && held !== null ? held : lists;
  if (shown !== held) setHeld(shown);
  return shown;
}
