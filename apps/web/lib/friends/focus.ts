"use client";

import { useLayoutEffect } from "react";

/** What is pressed to be done goes when it is done, and with it the place of the keyboard. `leave` is told of the element with this `id` as it goes with the focus on it. */
export function useLeavesFocus(id: string, leave: (element: HTMLElement) => void): void {
  useLayoutEffect(() => {
    const element = document.getElementById(id);
    return () => {
      if (element !== null && element === document.activeElement) leave(element);
    };
  }, [id, leave]);
}

/**
 * Leaves the keyboard on the field for a name, or on the player's card it was pressed on. Not on what comes next, where a
 * second press of Enter would answer somebody else, or do something else; and not after a finger, for a phone would open
 * its own keyboard.
 */
export function keyboardStays(): void {
  if (document.activeElement?.matches(":focus-visible")) document.querySelector<HTMLElement>(".askField input, .playerCard")?.focus({ preventScroll: true });
}
