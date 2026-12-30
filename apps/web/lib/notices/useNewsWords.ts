"use client";

import { useEffect, useMemo, useState } from "react";

import type { Locale } from "../i18n";
import type { teamNewsTexts, TeamNewsTexts } from "../teams/newsTexts";

/** What is told of a team outside its own screen. In all languages the words would make the page's first load heavier, so they come a moment later. `undefined`: they are on their way; `null`: they did not come. `isWanted`: not asked for before. */
export function useNewsWords(locale: Locale, isWanted = true): TeamNewsTexts | null | undefined {
  const [texts, setTexts] = useState<typeof teamNewsTexts | null>();
  useEffect(() => {
    if (!isWanted) return;
    import("../teams/newsTexts").then(
      ({ teamNewsTexts }) => setTexts(() => teamNewsTexts),
      () => setTexts(null)
    );
  }, [isWanted]);
  return useMemo(() => texts && texts(locale), [texts, locale]);
}
