"use client";

import { useSyncExternalStore } from "react";

/** Whether the window is so now, and from then on. */
function matching(query: string): () => boolean {
  const subscribe = (changed: () => void): (() => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  };
  return () => useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** Up to this width the style sheets of Teams draw the layer for a phone: one part at a time. */
export const useIsPhone = matching("(max-width: 820px)");
/** In such a window the hall is not beside the lists: there is room for the bank alone. */
export const useHasNoHall = matching("(max-width: 1000px) and (max-height: 599.98px)");
