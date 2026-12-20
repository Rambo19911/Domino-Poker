"use client";

import { useEffect, useState } from "react";

export interface ResetLink {
  /** The token of a password-reset link this page was opened with; null: none, or done. */
  readonly token: string | null;
  readonly done: () => void;
}

/**
 * Fāze 5: paroles atjaunošanas links (`#reset=<token>`) → reset ekrāns. Tokenu
 * lasām no URL hash (nenonāk servera/proxy logos), turam tikai state, un uzreiz
 * iztīram URL, lai tas nepaliek adreses joslā / pārlūka vēsturē.
 */
export function useResetLink(): ResetLink {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const marker = "#reset=";
    if (window.location.hash.startsWith(marker)) {
      const found = window.location.hash.slice(marker.length);
      if (found) {
        setToken(decodeURIComponent(found));
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    }
  }, []);
  return { token, done: () => setToken(null) };
}
