"use client";

import type { league } from "@domino-poker/shared";
import { useState, type CSSProperties } from "react";

import { effectsAllowed } from "../../lib/effects/motion";
import type { AppStrings, Locale } from "../../lib/i18n";
import { resultOf, wayInGroup, type CountedDay } from "../../lib/league/dayResult";
import { signed } from "../../lib/league/ownWeek";
import type { LeagueTexts } from "../../lib/league/texts";
import { COUNT_MS, useCounted } from "../../lib/league/useCounted";
import { useLeague } from "../../lib/league/useLeague";
import { withNodes } from "../../lib/teams/withNodes";
import { formatNumber } from "../../lib/text/format";
import { botName, GroupHead, GroupRow, keyOf, lastUpOf } from "./LeagueGroup";

interface Ways {
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly t: LeagueTexts;
}

/** What the game of `day` has brought: the points count up, and then the own row of the group goes to its new place. */
export function DayResult({ day, token, ...ways }: Ways & { readonly day: string; readonly token: string | null }) {
  const { me, group, hasFailed } = useLeague(token);
  const result = resultOf(me, day);
  if (result === null) return null;
  if (typeof result === "string") return <p className="lgDay" role="status">{ways.t(hasFailed ? "loadFailed" : result === "closing" ? "counting" : "pointsSoon")}</p>;
  // The group of another day does not have these points.
  return <Counted day={result} rows={group?.today === day ? group.rows : []} {...ways} />;
}

function Counted({ day, rows, labels, locale, t }: Ways & { readonly day: CountedDay; readonly rows: readonly league.LeagueRow[] }) {
  const counted = useCounted(day.points);
  const way = wayInGroup(rows);
  const [moves] = useState(effectsAllowed);
  return (
    <section className="lgDay" aria-label={t("todayResult", { points: formatNumber(locale, day.points) })}>
      <p className="lgResult">{withNodes(t("todayResult"), { points: <b>{formatNumber(locale, counted)}</b> })}</p>
      <Sum day={day} labels={labels} locale={locale} t={t} />
      {way === null ? null : (
        <div className="lgNear" role="table" aria-label={t("group")} style={{ "--count-ms": `${COUNT_MS}ms` } as CSSProperties}>
          <GroupHead t={t} />
          <div role="rowgroup">
            {way.rows.map(({ row, from }) => {
              // The points of the week grow with those of the day.
              const now = row.kind === "person" && row.isMe ? { ...row, points: row.points - way.gained + Math.min(counted, way.gained) } : row;
              return (
                <div key={keyOf(row)} role="presentation" className="lgWay" data-moves={(moves && from !== 0) || undefined} style={{ "--from": from } as CSSProperties}>
                  <GroupRow row={now} isLastUp={row === lastUpOf(rows)} labels={labels} locale={locale} t={t} />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

/** How the points of the day came. Nothing of it where the server's own bot stood in for the club bot. */
export function Sum({ day: { sum }, labels, locale, t }: Ways & { readonly day: CountedDay }) {
  if (sum === null) return null;
  return <p className="lgSum">{t("howCounted", { base: sum.base, mine: signed(locale, sum.mine), bot: botName(sum.bot, labels), club: signed(locale, -sum.club) })}</p>;
}
