"use client";

import { useEffect } from "react";

import { reportClientError } from "../lib/errors/reportClientError";

export interface ErrorScreenProps {
  readonly error: Error & { digest?: string };
  /** Next.js: mēģina vēlreiz uzzīmēt to pašu lapas daļu. */
  readonly reset: () => void;
}

/**
 * Tas, ko spēlētājs redz, ja lapas zīmēšana nobrūk: īss paziņojums un divas izejas,
 * nevis balts ekrāns. Kļūda tiek paziņota serverim.
 *
 * Teksts ir angliski un nenāk no `lib/i18n`: šis ekrāns parādās tieši tad, kad kaut kas
 * nav ielādējies, un tulkojumu chunk var būt viens no tiem (sk. `PwaRegister`).
 */
export function ErrorScreen({ error, reset }: ErrorScreenProps) {
  useEffect(() => {
    reportClientError("render", error);
  }, [error]);

  return (
    <main className="notFoundPage" role="alert">
      <h1>Something went wrong</h1>
      <p>The game hit an unexpected error. Your coins and progress are safe on the server.</p>
      <p className="errorScreenActions">
        <button type="button" onClick={reset}>
          Try again
        </button>
        <button type="button" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      </p>
    </main>
  );
}
