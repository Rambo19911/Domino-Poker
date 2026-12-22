import { useSyncExternalStore } from "react";

/** The width up to which `store.css` draws the store for a phone. */
const PHONE = "(max-width: 480px)";

function subscribe(changed: () => void): () => void {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}

export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
}
