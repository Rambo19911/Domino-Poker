"use client";

import type { AnalystWeekShown } from "@domino-poker/shared";
import { useEffect, useMemo, useState } from "react";

import type { Locale } from "../i18n";
import type { analystTexts, AnalystTexts } from "./texts";
import { fetchAnalystWeek, type WeekAnswer } from "./week";

export interface AnalystWeekView {
  /** `undefined`: they are on their way. In all languages they would make the page's first load heavier. */
  readonly words: AnalystTexts | undefined;
  readonly said: WeekAnswer | { readonly status: "loading" };
  /** There is no such table: the server has none, or the words did not come. */
  readonly isMissing: boolean;
  /** Asks for a week. The one that is shown stays until the other has come. */
  readonly show: (week: AnalystWeekShown) => void;
  readonly retry: () => void;
}

const LOADING = { status: "loading" } as const;

/** The Analyst's ranking, asked for as soon as the window with its tab is open: whether there is a tab at all is known by the answer. */
export function useAnalystWeek(getToken: () => string | undefined, locale: Locale): AnalystWeekView {
  const [texts, setTexts] = useState<typeof analystTexts | null>();
  const [said, setSaid] = useState<AnalystWeekView["said"]>(LOADING);
  const [asked, setAsked] = useState<{ readonly week?: AnalystWeekShown }>({});

  useEffect(() => {
    import("./texts").then(
      (came) => setTexts(() => came.analystTexts),
      () => setTexts(null)
    );
  }, []);
  useEffect(() => {
    let isOver = false;
    void fetchAnalystWeek(getToken(), asked.week).then((answer) => {
      if (!isOver) setSaid(answer);
    });
    return () => {
      isOver = true;
    };
  }, [getToken, asked]);

  return {
    words: useMemo(() => texts?.(locale), [texts, locale]),
    said,
    isMissing: texts === null || said.status === "none",
    show: (week) => setAsked({ week }),
    retry: () => {
      setSaid(LOADING);
      setAsked({ ...asked });
    }
  };
}
