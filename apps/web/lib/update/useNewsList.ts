"use client";

import { useCallback, useEffect, useReducer, useState } from "react";

import type { Locale } from "../i18n";
import { FIRST_LIST, oldestOf, reduceNews, type NewsList, type ShownNote } from "./news";
import { fetchNote, fetchReleases } from "./newsApi";

/** The versions that have notes, from the newest; `ask` brings the next page, or the one that did not come. */
export function useNewsList(): { readonly list: NewsList; readonly ask: () => void } {
  const [list, dispatch] = useReducer(reduceNews, FIRST_LIST);
  const load = useCallback(async (before: string | undefined) => {
    const page = await fetchReleases(before);
    dispatch(page === null ? { type: "failed" } : { type: "page", page });
  }, []);
  useEffect(() => void load(undefined), [load]);

  const ask = (): void => {
    if (list.status === "loading") return;
    dispatch({ type: "ask" });
    void load(oldestOf(list));
  };
  return { list, ask };
}

/** The notes of one version, asked for once they are wanted and then kept. `null`: on their way, or not wanted yet. */
export function useVersionNote(locale: Locale, version: string, wanted: boolean): { readonly note: ShownNote | "failed" | null; readonly retry: () => void } {
  const [note, setNote] = useState<ShownNote | "failed" | null>(null);
  useEffect(() => {
    if (!wanted || note !== null) return;
    let current = true;
    void fetchNote(locale, version).then((answer) => {
      if (current) setNote(answer ?? "failed");
    });
    return () => {
      current = false;
    };
  }, [locale, version, wanted, note]);
  return { note, retry: () => setNote(null) };
}
