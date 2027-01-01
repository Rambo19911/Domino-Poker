"use client";

import { useEffect, useState } from "react";

/** The tab Letters, with its words in every language: code of its own, for the lobby needs none of it. */
const load = () => import("../letters/LettersTab");
export type LettersCode = Awaited<ReturnType<typeof load>>;

/** Once it has come it is kept: the window opens with it the next time. */
let known: LettersCode | null = null;

/** `coming`: it is asked for. Null: nobody wants it, or there is no connection to bring it; the next window asks again. */
export function useLettersCode(isWanted: boolean): LettersCode | "coming" | null {
  const [code, setCode] = useState<LettersCode | "coming" | null>(() => known ?? "coming");
  useEffect(() => {
    if (!isWanted) return;
    load().then(
      (came) => {
        known = came;
        setCode(came);
      },
      () => setCode(null)
    );
  }, [isWanted]);
  return isWanted ? code : null;
}
