import { analystWeekSchema, type AnalystWeek, type AnalystWeekShown, type RankBadgeId } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { inTime } from "../daily/inTime";
import type { Locale } from "../i18n";
import { intlTags } from "../text/translate";

/** Gold, silver and bronze for the first three of a week, each with the number of the place on it. */
export const WINNER_MEDALS: readonly RankBadgeId[] = ["rank_3", "rank_12", "rank_21"];

/** What came when the ranking was asked for. `none`: a server from before the ranking, which has no such table. `now` is the server's clock. */
export type WeekAnswer = { readonly status: "failed" | "none" } | { readonly status: "ready"; readonly week: AnalystWeek; readonly now: () => number };

const NO_SUCH_TABLE: readonly number[] = [401, 404];

/** `asked`: without it the server chooses the week the table opens on. */
export async function fetchAnalystWeek(token: string | undefined, asked: AnalystWeekShown | undefined): Promise<WeekAnswer> {
  const answer = await requestJson<unknown>(`/review/week${asked === undefined ? "" : `?of=${asked}`}`, inTime(jsonInit("GET", undefined, token)));
  if (!answer.ok) return { status: NO_SUCH_TABLE.includes(answer.status) ? "none" : "failed" };
  const week = analystWeekSchema.safeParse(answer.data).data;
  if (week === undefined) return { status: "failed" };
  const ahead = week.serverNow - Date.now();
  return { status: "ready", week, now: () => Date.now() + ahead };
}

/** Points lost a round, with one decimal always, so that the column stands in line. */
export const formatScore = (locale: Locale, score: number): string =>
  new Intl.NumberFormat(intlTags(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(score);
