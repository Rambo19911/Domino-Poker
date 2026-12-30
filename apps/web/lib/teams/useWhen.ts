"use client";

import { useMemo } from "react";

import type { Locale } from "../i18n";
import { daysBefore, talkTime, useToday } from "../social/talkTime";
import { shortDays } from "../text/format";

export interface When {
  readonly short: string;
  /** In full, for who hears the page. */
  readonly said: string;
}

/** When something was, as short as it can be said: the hour today, and before that how many days ago. */
export function useWhen(locale: Locale): (at: number) => When {
  const words = useMemo(() => talkTime(locale), [locale]);
  const today = useToday();
  return (at) => {
    const ago = daysBefore(at, today);
    const said = ago === 0 ? words.clock(at) : words.day(at, today);
    return { short: ago === 0 ? said : shortDays(locale, ago), said };
  };
}
