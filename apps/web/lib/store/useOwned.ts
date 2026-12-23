"use client";

import { useEffect, useState } from "react";

import { apiFetchOwned } from "./storeApi";

const NOTHING: readonly string[] = [];

/**
 * What the signed-in player owns in the store: nothing for a guest, and `null` until
 * `/store/owned` has answered. The server decides for itself what the player may do.
 */
export function useOwned(authToken: string | null | undefined, getToken?: () => string | undefined): readonly string[] | null {
  const [owned, setOwned] = useState<readonly string[] | null>(NOTHING);

  useEffect(() => {
    const token = authToken === null || authToken === undefined ? undefined : (getToken?.() ?? authToken);
    if (!token) {
      setOwned(NOTHING);
      return;
    }
    // Another account begins anew: nothing of the one before may be left while the answer is on its way.
    setOwned(null);
    let cancelled = false;
    void apiFetchOwned(token).then((result) => {
      if (!cancelled && result.ok) setOwned(result.data.owned);
    });
    return () => {
      cancelled = true;
    };
  }, [authToken, getToken]);

  return owned;
}
