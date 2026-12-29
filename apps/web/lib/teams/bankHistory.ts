"use client";

import type { TeamHistory } from "@domino-poker/shared";
import { useEffect, useState, useSyncExternalStore } from "react";

import type { Locale } from "../i18n";
import { intlLocale } from "../text/translate";
import { mine } from "./mine";
import { fetchTeamHistory } from "./teamsApi";
import type { TeamTexts } from "./texts";

/** The books of the bank, as far as they were read: the newest movement first, and no hole between two of them. */

export type Movement = TeamHistory["rows"][number];

/** The books with the newest page read again. If more has moved since than one page tells of, what was known lies behind a hole and goes. */
export function withNewest(known: TeamHistory | null, page: TeamHistory): TeamHistory {
  const last = known?.rows[0]?.at;
  if (known === null || !page.rows.some(({ at }) => at === last)) return page;
  return { rows: [...page.rows.filter(({ at }) => at > last!), ...known.rows], next: known.next };
}

/** The books with the page that was asked for with `before`. They may have begun anew since then: it does not belong to those. */
export const withOlder = (known: TeamHistory | null, before: number, page: TeamHistory): TeamHistory | null =>
  known?.next === before ? { rows: [...known.rows, ...page.rows], next: page.next } : known;

/** What is written about a movement, by the key of its words. `null`: the name of whose coins they were says it all. */
export function moveWords({ reason, member, by }: Pick<Movement, "reason" | "member" | "by">): "moveTook" | "moveGave" | "moveShare" | "moveBurned" | null {
  switch (reason) {
    case "grant":
      return member !== null && member.u === by?.u ? "moveTook" : "moveGave";
    case "share":
      return "moveShare";
    case "burned":
      return "moveBurned";
    default:
      return null;
  }
}

/** The movements of each day by the calendar of who looks. */
export function byDays(rows: readonly Movement[]): readonly (readonly [Movement, ...Movement[]])[] {
  const days: [Movement, ...Movement[]][] = [];
  for (const row of rows) {
    const day = days.at(-1);
    if (day !== undefined && isSameDay(day[0].at, row.at)) day.push(row);
    else days.push([row]);
  }
  return days;
}

const isSameDay = (one: number, other: number): boolean => new Date(one).toDateString() === new Date(other).toDateString();

/** The day as one speaks of it; the year only where it is another one. */
export function dayWords(at: number, now: number, locale: Locale, t: TeamTexts): string {
  if (isSameDay(at, now)) return t("today");
  if (isSameDay(at, new Date(now).setDate(new Date(now).getDate() - 1))) return t("yesterday");
  // A browser that lacks the language writes the day in numbers alone.
  const isNamed = Intl.DateTimeFormat.supportedLocalesOf(intlLocale(locale)).length > 0;
  const isThisYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(isNamed ? intlLocale(locale) : "uk", { day: "numeric", month: isNamed ? "long" : "numeric", ...(isThisYear ? {} : { year: "numeric" }) }).format(at);
}

export interface BankHistory {
  /** `null`: nothing was read yet. */
  readonly rows: readonly Movement[] | null;
  /** The last question was not answered. What is known stays. */
  readonly hasFailed: boolean;
  /** Asks for the older ones, or once more for the first. `null`: these are all. */
  readonly more: (() => void) | null;
  /** The answer to `more` is on its way. */
  readonly isBusy: boolean;
}

/** Whoever the team on the screen was told to. */
const reader = (): string | null => mine.get()?.token ?? null;
const nobody = (): null => null;

/** The books of the player's bank. `bank`: what is in it now; another sum has another movement, and the newest are asked for again. */
export function useBankHistory(bank: number): BankHistory {
  const token = useSyncExternalStore(mine.subscribe, reader, nobody);
  const [known, setKnown] = useState<TeamHistory | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [times, setTimes] = useState(0);
  const { rows, next } = known ?? { rows: null, next: undefined };

  /** Puts a page that came to those that are known. */
  const add = (page: TeamHistory | null, to: (books: TeamHistory | null, page: TeamHistory) => TeamHistory | null): void => {
    setIsBusy(false);
    setHasFailed(page === null);
    if (page !== null) setKnown((books) => to(books, page));
  };
  useEffect(() => {
    if (token === null) return undefined;
    let isOver = false;
    void fetchTeamHistory(token).then((page) => (isOver ? undefined : add(page, withNewest)));
    return () => {
      isOver = true;
    };
  }, [token, bank, times]);

  const more = (): void => {
    if (isBusy) return;
    setIsBusy(true);
    if (typeof next === "number") void fetchTeamHistory(token!, next).then((page) => add(page, (books, older) => withOlder(books, next, older)));
    else setTimes((nth) => nth + 1);
  };
  return { rows, hasFailed, isBusy, more: next === null ? null : more };
}
