"use client";

import { useEffect, useMemo, useState } from "react";

import type { friendTexts, FriendTexts } from "./texts";
import type { Locale } from "../i18n";

/** Once they have come they are kept, so that the next to say something of friends does not wait. */
let known: typeof friendTexts | null = null;

/** What is said of friends and of the links between players, once somebody `isWanted` them: all their languages are not in the page's first load, which would be 28 kB heavier. */
export function useFriendWords(isWanted: boolean, locale: Locale): FriendTexts | null {
  const [words, setWords] = useState(() => known);
  useEffect(() => {
    if (!isWanted) return;
    import("./texts").then(
      (texts) => {
        known = texts.friendTexts;
        setWords(() => known);
      },
      // Without a connection there is nobody to speak of either; the next one that is wanted asks again.
      () => undefined
    );
  }, [isWanted]);
  return useMemo(() => words?.(locale) ?? null, [words, locale]);
}
