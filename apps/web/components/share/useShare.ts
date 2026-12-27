"use client";

import { useState } from "react";

import type { Shared } from "./ways";

/**
 * Chrome on Windows has `navigator.share` too, and its list has no messenger of most players in it: only a device that
 * is held in the hand shares by its own list of apps.
 */
const hasOwnList = (): boolean => "share" in navigator && typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;

/** How a press on a button that shares goes on: with the phone's own list of apps, or with a window, which is open until `close`. */
export function useShare(): { readonly share: (shared: Shared) => void; readonly isOpen: boolean; readonly close: () => void } {
  const [isOpen, setIsOpen] = useState(false);
  const share = ({ sentence, address }: Shared): void => {
    if (!hasOwnList()) return setIsOpen(true);
    navigator.share({ text: sentence, url: address }).catch((why: unknown) => {
      // The player closed the list: that is an answer too.
      if (!(why instanceof DOMException && why.name === "AbortError")) setIsOpen(true);
    });
  };
  return { share, isOpen, close: () => setIsOpen(false) };
}
