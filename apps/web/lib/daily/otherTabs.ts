import { useEffect, useRef } from "react";

import { writeLocalStorage } from "../safeStorage";

const TAKEN_KEY = "domino-poker-reward-taken";

/** Tells the game's other tabs that a task's reward was taken here. Only what changes is heard there. */
export function tellOtherTabs(): void {
  writeLocalStorage(TAKEN_KEY, String(Date.now()));
}

/** Hears of a reward that another tab has taken. */
export function useTakenElsewhere(onTaken: () => void): void {
  const newest = useRef(onTaken);
  newest.current = onTaken;
  useEffect(() => {
    const hear = ({ key }: StorageEvent): void => {
      if (key === TAKEN_KEY) newest.current();
    };
    window.addEventListener("storage", hear);
    return () => window.removeEventListener("storage", hear);
  }, []);
}
