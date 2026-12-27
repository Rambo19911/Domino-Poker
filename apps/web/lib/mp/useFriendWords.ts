"use client";

import { useEffect, useState } from "react";

import type { friendTexts, FriendTexts } from "../friends/texts";
import type { Locale } from "../i18n";

/** What the links between players say, once somebody `isWanted` them: all their languages are not in the page's first load. */
export function useFriendWords(isWanted: boolean, locale: Locale): FriendTexts | null {
  const [words, setWords] = useState<typeof friendTexts | null>(null);
  useEffect(() => {
    if (!isWanted) return;
    import("../friends/texts").then(
      (texts) => setWords(() => texts.friendTexts),
      // Without a connection there is no table to speak of either; the next one that is wanted asks again.
      () => undefined
    );
  }, [isWanted]);
  return words === null ? null : words(locale);
}
