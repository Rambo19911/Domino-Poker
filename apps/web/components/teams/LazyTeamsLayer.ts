"use client";

import { useEffect, useState } from "react";

/** The screen of Teams, with its words in every language, is code of its own: no page is heavier for it before somebody goes there. */
const load = () => import("./TeamsLayer").then(({ TeamsLayer }) => TeamsLayer);
type Layer = Awaited<ReturnType<typeof load>>;

/**
 * The layer, once it is wanted and has come. Until then the lobby stays as it is, and can be used. `onFailed`: there is no
 * connection to bring it; the next time it is wanted it is asked for again.
 */
export function useLazyTeamsLayer(isWanted: boolean, onFailed: () => void): Layer | null {
  const [layer, setLayer] = useState<Layer | null>(null);
  useEffect(() => {
    if (!isWanted) return undefined;
    let isOver = false;
    load().then(
      (came) => setLayer(() => came),
      () => {
        if (!isOver) onFailed();
      }
    );
    return () => {
      isOver = true;
    };
  }, [isWanted, onFailed]);
  return isWanted ? layer : null;
}
