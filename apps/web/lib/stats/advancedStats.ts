import { advancedStatsSchema, type AdvancedStats, type GameTally } from "@domino-poker/shared";

import { jsonInit, requestJson } from "../auth/authApi";
import { intlLocale } from "../text/translate";
import type { Locale } from "../i18n";

/** Which games are counted. */
export type StatsScope = "all" | "sp" | "mp";

/** From fewer rounds than this a bid's percentage would say more about luck than about the player. */
const ENOUGH_ROUNDS = 20;
/** A week of so few games is drawn as a lesser point. */
export const FEW_GAMES = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface BidRow {
  readonly bid: number;
  readonly played: number;
  /** `null`: too few rounds to tell. */
  readonly percent: number | null;
}

export interface WeekPoint {
  /** Its Monday, 00:00 UTC (ms). */
  readonly start: number;
  readonly games: number;
  /** `null`: no games, which is not the same as none won. */
  readonly percent: number | null;
}

/** `undefined`: they did not come. */
export async function fetchAdvancedStats(token: string | undefined): Promise<AdvancedStats | undefined> {
  if (token === undefined) return undefined;
  const answer = await requestJson<unknown>("/stats/advanced", jsonInit("GET", undefined, token));
  return answer.ok ? advancedStatsSchema.safeParse(answer.data).data : undefined;
}

export function winPercent({ games, wins }: GameTally): number | null {
  return games === 0 ? null : Math.round((wins / games) * 100);
}

function counted(scope: StatsScope, sp: number, mp: number): number {
  return (scope === "mp" ? 0 : sp) + (scope === "sp" ? 0 : mp);
}

export function bidRows({ bids }: AdvancedStats, scope: StatsScope): readonly BidRow[] {
  return bids.sp.map((sp, bid) => {
    const mp = bids.mp[bid] ?? { played: 0, made: 0 };
    const played = counted(scope, sp.played, mp.played);
    const made = counted(scope, sp.made, mp.made);
    return { bid, played, percent: played < ENOUGH_ROUNDS ? null : Math.round((made / played) * 100) };
  });
}

export function weekPoints({ weeks }: AdvancedStats, scope: StatsScope): readonly WeekPoint[] {
  return weeks.map(({ start, sp, mp }) => {
    const games = counted(scope, sp.games, mp.games);
    const wins = counted(scope, sp.wins, mp.wins);
    return { start, games, percent: winPercent({ games, wins }) };
  });
}

/** How a week is written: its first day, or all of it. The weeks are the server's, so the days are UTC's. */
export function weekTexts(locale: Locale): { readonly firstDay: (start: number) => string; readonly whole: (start: number) => string } {
  const named = Intl.DateTimeFormat.supportedLocalesOf(intlLocale(locale)).length > 0;
  // Chrome knows no Belarusian and would write the months in English: there they are numbers, written as in Ukrainian.
  const format = new Intl.DateTimeFormat(named ? intlLocale(locale) : "uk", { day: "numeric", month: named ? "short" : "numeric", timeZone: "UTC" });
  return {
    firstDay: (start) => format.format(start),
    whole: (start) => {
      const end = start + 6 * DAY_MS;
      // Over the turn of the year `Intl` would write both years, and twelve weeks need none.
      const oneYear = new Date(start).getUTCFullYear() === new Date(end).getUTCFullYear();
      return oneYear ? format.formatRange(start, end) : `${format.format(start)} – ${format.format(end)}`;
    }
  };
}
