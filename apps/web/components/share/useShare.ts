"use client";

import { useState } from "react";

import type { Shared } from "./ways";

/**
 * Chrome on Windows has `navigator.share` too, and its list has no messenger of most players in it: only a device that
 * is held in the hand shares by its own list of apps.
 */
const hasOwnList = (): boolean => "share" in navigator && typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;

export interface Sharing {
  /** Goes on with the phone's own list of apps, or with a window, which is open until `close`. */
  readonly share: (shared: Shared) => void;
  /** Opens the window whatever the device is. */
  readonly open: () => void;
  readonly isOpen: boolean;
  /** In the open window: `share` leads to the phone's own list of apps, so the window needs no ways of its own. */
  readonly hasList: boolean;
  readonly close: () => void;
}

/** How a press on a button that shares goes on. */
export function useShare(): Sharing {
  const [isOpen, setIsOpen] = useState(false);
  const [isRefused, setIsRefused] = useState(false);
  const open = (): void => setIsOpen(true);
  const share = ({ sentence, address }: Shared): void => {
    if (!hasOwnList()) return open();
    navigator.share({ text: sentence, url: address }).catch((why: unknown) => {
      // The player closed the list: that is an answer too.
      if (why instanceof DOMException && why.name === "AbortError") return;
      setIsRefused(true);
      open();
    });
  };
  return { share, open, isOpen, hasList: isOpen && !isRefused && hasOwnList(), close: () => setIsOpen(false) };
}
