"use client";

import { useEffect, useState } from "react";

import { hintsPerRound } from "@domino-poker/shared";

import { apiFetchOwned } from "./storeApi";

/**
 * How many hints a round the signed-in player's level of the Sage gives: 0 without one, for a
 * guest and until `/store/owned` has answered. The server counts for itself in multiplayer.
 */
export function useHintsPerRound(
  authToken: string | null | undefined,
  getToken?: () => string | undefined
): number {
  const [hints, setHints] = useState(0);

  useEffect(() => {
    if (authToken === null || authToken === undefined) {
      setHints(0);
      return;
    }
    const token = getToken?.() ?? authToken;
    if (!token) {
      setHints(0);
      return;
    }
    // Tokena/lietotāja maiņa: sākam ar 0 (nezināms līdz apstiprinājumam) — citādi
    // iepriekšējā īpašnieka padomi noplūstu jaunam lietotājam, kamēr `/store/owned` vēl nav
    // atbildējis vai atgriež kļūdu. Serveris tik un tā paliek autoritatīvs (noraida `not_owned`).
    setHints(0);
    let cancelled = false;
    void apiFetchOwned(token).then((result) => {
      if (cancelled || !result.ok) return;
      setHints(hintsPerRound(result.data.owned));
    });
    return () => {
      cancelled = true;
    };
  }, [authToken, getToken]);

  return hints;
}
