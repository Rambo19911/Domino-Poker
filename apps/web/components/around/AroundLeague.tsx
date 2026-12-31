"use client";

import { useEffect, useMemo, useRef } from "react";

import { aroundLeague, type DayIs } from "../../lib/around/around";
import { useStill } from "../../lib/around/useStill";
import type { Locale } from "../../lib/i18n";
import type { LeagueTexts } from "../../lib/league/texts";
import { useLeague } from "../../lib/league/useLeague";
import type { MpGameTableView } from "../../lib/mp/gameTableView";
import { formatNumber } from "../../lib/text/format";
import { AroundPanel } from "./AroundPanel";

export interface AroundLeagueProps {
  readonly token: string | null;
  readonly table: Pick<MpGameTableView, "currentRound" | "totalRounds" | "viewerSeat" | "isViewerTurn">;
  readonly locale: Locale;
  readonly t: LeagueTexts;
}

const SAID = { played: { sign: "done", shade: "full", word: "played" }, notPlayed: { sign: "ahead", shade: "empty", word: "notPlayed" } } as const satisfies Record<DayIs, object>;

/** Around the league's table: the round, the points of the day, and the player's group. */
export function AroundLeague({ token, table: { currentRound: round, totalRounds: rounds, viewerSeat, isViewerTurn }, locale, t }: AroundLeagueProps) {
  const group = useGroup(token, round);
  const around = useStill(useMemo(() => group && aroundLeague(group), [group]), isViewerTurn);
  const counts = around?.counts ?? null;
  return (
    <AroundPanel
      locale={locale}
      round={round}
      rounds={rounds}
      roundWords={t("roundOf", { round, rounds })}
      beside={<>{t("pointsToday")} <b>{formatNumber(locale, viewerSeat?.totalScore ?? 0)}</b></>}
      counts={counts && { title: t("today"), parts: counts.map(({ is, count }) => ({ ...SAID[is], count, word: t(SAID[is].word) })) }}
      best={{ title: t("bestOfWeek"), people: around?.best ?? [] }}
    />
  );
}

/** The player's group. Nobody tells the page that another of them has played: it asks with each new round. */
function useGroup(token: string | null, round: number) {
  const { group, refresh } = useLeague(token);
  const asked = useRef(round);
  useEffect(() => {
    if (asked.current === round) return;
    asked.current = round;
    refresh();
  }, [round, refresh]);
  return group;
}
