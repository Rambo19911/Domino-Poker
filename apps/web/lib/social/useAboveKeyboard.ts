"use client";

import { useEffect, type RefObject } from "react";

/** Between the foot and the keyboard, in pixels. */
const ROOM = 8;

/** Keeps what is at the foot of `box` over a phone's keyboard, which covers the page without making it smaller. */
export function useAboveKeyboard(box: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const [seen, element] = [window.visualViewport, box.current];
    if (!seen || element === null) return undefined;
    const fit = (): void => {
      // Less is seen of a page that two fingers have enlarged, too: that is no keyboard.
      const covered = seen.scale > 1.01 ? 0 : element.getBoundingClientRect().bottom - seen.offsetTop - seen.height;
      element.style.paddingBottom = covered > 1 ? `${covered + ROOM}px` : "";
    };
    fit();
    seen.addEventListener("resize", fit);
    seen.addEventListener("scroll", fit);
    return () => {
      element.style.paddingBottom = "";
      seen.removeEventListener("resize", fit);
      seen.removeEventListener("scroll", fit);
    };
  }, [box]);
}
