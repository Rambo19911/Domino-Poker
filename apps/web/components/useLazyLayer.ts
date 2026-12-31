"use client";

import { useEffect, useState } from "react";

/**
 * A part of the page whose code comes by itself, once it is wanted and has come; the lobby can be used until then. `onFailed`: there is
 * no connection to bring it; the next time it is wanted it is asked for again. `load` must stay the same function.
 */
export function useLazyLayer<Layer>(load: () => Promise<Layer>, isWanted: boolean, onFailed: () => void): Layer | null {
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
  }, [load, isWanted, onFailed]);
  return isWanted ? layer : null;
}
