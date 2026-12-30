"use client";

import { useSyncExternalStore } from "react";

/** A hook that says whether the window is so now, and from then on. On the server it is not. */
export function matching(query: string): () => boolean {
  const subscribe = (changed: () => void): (() => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  };
  return () => useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}
