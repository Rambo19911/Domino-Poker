"use client";

import { useEffect, useRef, useState } from "react";

/** After the hand has been still for so long, the list may move. */
const STILL_MS = 1_000;

/**
 * The order in which a list is shown that changes while it is looked at. It is the one that is `wanted`, but not while
 * the hand is at work on the list: a row that jumps away between the look and the press is a press on somebody else.
 * Whoever comes meanwhile stands at the end. `hand`: for the element whose rows are to keep still.
 */
export function useSteadyOrder<T extends { readonly u: string }>(wanted: readonly T[]) {
  const [isBusy, setIsBusy] = useState(false);
  const isDown = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const before = useRef<readonly T[]>([]);
  const shown = isBusy ? inOrderOf(before.current, wanted) : wanted;
  useEffect(() => {
    before.current = shown;
  }, [shown]);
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
  return { shown, hand };
}

function inOrderOf<T extends { readonly u: string }>(before: readonly T[], wanted: readonly T[]): readonly T[] {
  const place = new Map(before.map(({ u }, nth) => [u, nth]));
  const placeOf = ({ u }: T): number => place.get(u) ?? before.length;
  return [...wanted].sort((a, b) => placeOf(a) - placeOf(b));
}
