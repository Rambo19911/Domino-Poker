"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/** After the hand has been still for so long, the list may move. */
const STILL_MS = 1_000;

/** Tells the list around that a menu of one of its rows is open, or is not any more. */
export const MenuInListContext = createContext<(isOpen: boolean) => void>(() => undefined);

/** For a menu, while it is there: the rows it stands among keep still. */
export function useMenuInList(): void {
  const tell = useContext(MenuInListContext);
  useEffect(() => {
    tell(true);
    return () => tell(false);
  }, [tell]);
}

/**
 * Whether the hand is at work on a list: a row that jumps away between the look and the press is a press on somebody
 * else, so nothing in it moves meanwhile. `hand`: for the element whose rows are to keep still. `onMenu`: for
 * `MenuInListContext` around them, for an open menu is read with a hand that lies still, or by the keyboard. `stillMs`: how
 * long the hand lies still while its player only reads, if that is longer than usual.
 */
export function useSteadyHand(stillMs = STILL_MS) {
  const [isBusy, setIsBusy] = useState(false);
  const isDown = useRef(false);
  const isMenuOpen = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const moved = useCallback((): void => {
    setIsBusy(true);
    clearTimeout(timer.current);
    if (!isDown.current && !isMenuOpen.current) timer.current = setTimeout(() => setIsBusy(false), stillMs);
  }, [stillMs]);
  const onMenu = useCallback(
    (isOpen: boolean): void => {
      isMenuOpen.current = isOpen;
      moved();
    },
    [moved]
  );
  const press = (down: boolean) => (): void => {
    isDown.current = down;
    moved();
  };
  const hand = { onPointerDown: press(true), onPointerUp: press(false), onPointerCancel: press(false), onPointerLeave: press(false), onPointerMove: moved, onScroll: moved };
  return { isBusy, hand, onMenu };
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
 * What rows and buttons follow from, as they show it: while the hand `isBusy` there it stays as it was, for one that
 * becomes another between the look and the press does what nobody wanted. `now` is the same object while nothing of it
 * changes; null: not known yet.
 */
export function useSteady<T extends object | null>(now: T, isBusy: boolean): T {
  const [held, setHeld] = useState(now);
  const shown = isBusy && held !== null ? held : now;
  if (shown !== held) setHeld(shown);
  return shown;
}
