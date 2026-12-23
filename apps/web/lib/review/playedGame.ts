import type { ReviewSummary } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { ShopTexts } from "../store/texts";
import { intlLocale } from "../text/translate";

/** What is known of a finished game of the player's beside its moves. */
export interface PlayedGame extends Pick<ReviewSummary, "finishedAt" | "placement"> {
  /** No later one was played, as far as anybody here can tell. */
  readonly isLast: boolean;
}

/** When a game ended, on the player's own clock: today, yesterday, or the day, with the year where it is another. */
export function whenPlayed(instant: number, locale: Locale, text: ShopTexts, now = Date.now()): string {
  // A browser that lacks the language gets numbers alone.
  const named = Intl.DateTimeFormat.supportedLocalesOf(intlLocale(locale)).length > 0;
  const [then, today] = [new Date(instant), new Date(now)];
  const format = (parts: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat(named ? intlLocale(locale) : "uk", parts).format(then);
  const clock = { hour: "2-digit", minute: "2-digit" } as const;
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (then.toDateString() === today.toDateString()) return text("reviewToday", { time: format(clock) });
  if (then.toDateString() === yesterday.toDateString()) return text("reviewYesterday", { time: format(clock) });
  const isThisYear = then.getFullYear() === today.getFullYear();
  return format({ day: "numeric", month: named ? "short" : "numeric", ...(isThisYear ? {} : { year: "numeric" }), ...clock });
}
