"use client";

import { useEffect, useState } from "react";

/** The league's window, with its words in every language, is code of its own, as the screen of Teams is. */
const load = () => import("./LeagueLayer").then(({ LeagueLayer }) => LeagueLayer);
type Layer = Awaited<ReturnType<typeof load>>;

/** The window, once it is wanted and has come; the lobby can be used until then. `onFailed`: there is no connection to bring it. */
export function useLazyLeagueLayer(isWanted: boolean, onFailed: () => void): Layer | null {
  const [layer, setLayer] = useState<Layer | null>(null);
  useEffect(() => {
    if (!isWanted) return undefined;
    const waits = new AbortController();
    void load()
      .then((came) => setLayer(() => came))
      .catch(() => waits.signal.aborted || onFailed());
    return () => waits.abort();
  }, [isWanted, onFailed]);
  return isWanted ? layer : null;
}
