"use client";

import { useSyncExternalStore } from "react";

/** Up to this width the style sheets of Teams draw the layer for a phone: one part at a time. */
const PHONE = "(max-width: 820px)";

function subscribe(changed: () => void): () => void {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}

export const useIsPhone = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
