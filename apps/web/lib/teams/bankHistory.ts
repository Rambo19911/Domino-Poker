"use client";

import type { TeamHistory } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import type { Locale } from "../i18n";
import { useSocialNews } from "../social/useSocial";
import { intlLocale } from "../text/translate";
import { useReader } from "./mine";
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
export function moveWords({ reason, member, by }: Pick<Movement, "reason" | "member" | "by">): "moveTook" | "moveGave" | "moveShare" | "moveBurned" | "moveCrystal" | null {
  switch (reason) {
    case "grant":
      return member !== null && member.u === by?.u ? "moveTook" : "moveGave";
    case "share":
      return "moveShare";
    case "burned":
      return "moveBurned";
    case "income":
      return "moveCrystal";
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
  /** The newest are missing, or the older ones that were asked for: no answer came. What is known stays. */
  readonly hasFailed: boolean;
  /** Asks for the newest if those are missing, and else for the older ones. `null`: these are all. */
  readonly more: (() => void) | null;
  /** The answer to `more` is on its way. */
  readonly isBusy: boolean;
}

/**
 * The books of the player's bank. `bank`: what is in it now; another sum has another movement, and the newest are asked for
 * again. So they are when the social line is back: what has moved meanwhile was told to nobody.
 */
export function useBankHistory(bank: number): BankHistory {
  const token = useReader();
  const [known, setKnown] = useState<TeamHistory | null>(null);
  /** The newest were asked for, and did not come. */
  const [isNewestMissing, setIsNewestMissing] = useState(false);
  /** The `before` of the older ones that did not come. Books that have begun anew end elsewhere, and miss nothing. */
  const [missingBefore, setMissingBefore] = useState<number | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [times, setTimes] = useState(0);
  const { rows, next } = known ?? { rows: null, next: undefined };

  const askNewest = (): void => setTimes((nth) => nth + 1);
  useSocialNews(({ type }) => {
    if (type === "SOCIAL_STATE") askNewest();
  });
  useEffect(() => {
    if (token === null) return undefined;
    let isOver = false;
    void fetchTeamHistory(token).then((page) => {
      if (isOver) return;
      setIsBusy(false);
      setIsNewestMissing(page === null);
      if (page !== null) setKnown((books) => withNewest(books, page));
    });
    return () => {
      isOver = true;
    };
  }, [token, bank, times]);

  const askOlder = async (before: number): Promise<void> => {
    const page = await fetchTeamHistory(token!, before);
    setIsBusy(false);
    setMissingBefore(page === null ? before : null);
    if (page !== null) setKnown((books) => withOlder(books, before, page));
  };
  const more = (): void => {
    if (isBusy) return;
    setIsBusy(true);
    if (isNewestMissing || typeof next !== "number") askNewest();
    else void askOlder(next);
  };
  const hasFailed = isNewestMissing || (missingBefore !== null && missingBefore === next);
  return { rows, hasFailed, isBusy, more: next === null && !isNewestMissing ? null : more };
}
