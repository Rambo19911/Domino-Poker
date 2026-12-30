"use client";

import { useEffect, useState } from "react";

import type { Locale } from "../i18n";
import { intlLocale, intlTags } from "../text/translate";

export interface TalkTime {
  /** "19:41", on the reader's own clock. */
  readonly clock: (at: number) => string;
  /** "Today", "Yesterday", "19 December", and with its year when that is another one. */
  readonly day: (at: number, today: number) => string;
}

/** How the times of a talk are written. Made once for all its lines: `Intl` takes its time to begin. */
export function talkTime(locale: Locale): TalkTime {
  const tags = intlTags(locale);
  // Chrome knows no Belarusian: its days are numbers there, and never words of another language.
  const isKnown = Intl.DateTimeFormat.supportedLocalesOf(intlLocale(locale)).length > 0;
  const clock = new Intl.DateTimeFormat(tags, { hour: "2-digit", minute: "2-digit" });
  const near = new Intl.RelativeTimeFormat(tags, { numeric: "auto" });
  const date = { day: "numeric", month: isKnown ? "long" : "numeric" } as const;
  const dayOf = new Intl.DateTimeFormat(tags, date);
  const dayOfYear = new Intl.DateTimeFormat(tags, { ...date, year: "numeric" });
  return {
    clock: (at) => clock.format(at),
    day: (at, today) => {
      const ago = daysBefore(at, today);
      if (isKnown && ago < 2) return withCapital(near.format(-ago, "day"), tags);
      return (new Date(at).getFullYear() === new Date(today).getFullYear() ? dayOf : dayOfYear).format(at);
    }
  };
}

const DAY_MS = 86_400_000;

/** The midnight before, where the reader is. */
export const dayStart = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

const withCapital = (words: string, tags: string[]): string => words.charAt(0).toLocaleUpperCase(tags) + words.slice(1);

/** How many days before `today` (as `dayStart`) something was. A clock that is behind the server's makes today's lines tomorrow's: they are of today. */
export const daysBefore = (at: number, today: number): number => Math.max(0, Math.round((today - dayStart(at)) / DAY_MS));

/** The day it is, as `dayStart`; a talk that stays open over midnight is told. */
export function useToday(): number {
  const [today, setToday] = useState(() => dayStart(Date.now()));
  useEffect(() => {
    const next = new Date(today).setHours(24, 0, 0, 0);
    const timer = window.setTimeout(() => setToday(dayStart(Date.now())), next - Date.now());
    return () => window.clearTimeout(timer);
  }, [today]);
  return today;
}
