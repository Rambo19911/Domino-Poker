"use client";

import { useCallback, useEffect, useReducer } from "react";

import type { Locale } from "../i18n";
import { FIRST_LIST, oldestOf, reduceNews, type NewsList } from "./news";
import { fetchNews } from "./newsApi";

/** The release notes in one language, from the newest; `ask` brings the next page, or the one that did not come. */
export function useNewsList(locale: Locale): { readonly list: NewsList; readonly ask: () => void } {
  const [list, dispatch] = useReducer(reduceNews, FIRST_LIST);
  const load = useCallback(
    async (before: string | undefined) => {
      const page = await fetchNews(locale, before);
      dispatch(page === null ? { type: "failed" } : { type: "page", page });
    },
    [locale]
  );
  useEffect(() => void load(undefined), [load]);

  const ask = (): void => {
    if (list.status === "loading") return;
    dispatch({ type: "ask" });
    void load(oldestOf(list));
  };
  return { list, ask };
}
