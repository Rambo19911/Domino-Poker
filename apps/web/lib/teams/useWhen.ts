"use client";

import { useMemo } from "react";

import type { Locale } from "../i18n";
import { talkTime, useToday } from "../social/talkTime";

/** When something was, as short as it can be said: the hour today, and before that the day. */
export function useWhen(locale: Locale): (at: number) => string {
  const words = useMemo(() => talkTime(locale), [locale]);
  const today = useToday();
  return (at) => (at >= today ? words.clock(at) : words.day(at, today));
}
