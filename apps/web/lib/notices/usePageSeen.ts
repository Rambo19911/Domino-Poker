import { useSyncExternalStore } from "react";

function subscribe(hear: () => void): () => void {
  document.addEventListener("visibilitychange", hear);
  return () => document.removeEventListener("visibilitychange", hear);
}

/** False while the page is in a tab nobody looks at. */
export const usePageSeen = (): boolean => useSyncExternalStore(subscribe, () => document.visibilityState !== "hidden", () => true);
