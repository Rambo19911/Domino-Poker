"use client";

import Link from "next/link";
import { useEffect } from "react";

import { isOnItsWay } from "@/lib/answer";
import { apiAnalyticsOverview, apiAnalyticsSegments, apiAnalyticsVisits, apiCup, apiOpenReports, apiSwitches, apiTeamsToMend, apiUpdate, type Answer, type VisitSummary } from "@/lib/api";
import { attentionOf, type Attention } from "@/lib/attention";
import type { AdminCupOverview } from "@/lib/cup";
import { pollWhileVisible } from "@/lib/poll";
import { useKnown } from "@/lib/useAnswer";

import { Unanswered } from "../Answered";
import { DayBars } from "../DayBars";
import { Metric } from "../Metric";
import { PageHead } from "../PageHead";
import { daysOf } from "../visits/VisitsPanel";

const REFRESH_MS = 30_000;

/** A server without the challenge has nothing to say of it, and that is no trouble. */
async function cupOrOff(): Promise<Answer<AdminCupOverview | null>> {
  const answer = await apiCup();
  return answer.kind === "refused" && answer.error === "cup_off" ? { kind: "view", view: null } : answer;
}

/** The first page after the sign-in: how it goes, and what to look at. What was seen last stays while the server does not answer. */
export default function OverviewPage() {
  const [visits, askVisits] = useKnown("", () => apiAnalyticsVisits(7, ""));
  const [accounts, askAccounts] = useKnown("", apiAnalyticsOverview);
  const [update, askUpdate] = useKnown("", apiUpdate);
  const [cup, askCup] = useKnown("", cupOrOff);
  const [switches, askSwitches] = useKnown("", apiSwitches);
  const [segments, askSegments] = useKnown("", apiAnalyticsSegments);
  const [teams, askTeams] = useKnown("", apiTeamsToMend);
  const [reports, askReports] = useKnown("", apiOpenReports);
  useEffect(() => {
    const asks = [askVisits, askAccounts, askUpdate, askCup, askSwitches, askSegments, askTeams, askReports];
    return pollWhileVisible(async () => void (await Promise.all(asks.map((ask) => ask()))), REFRESH_MS);
  }, []);

  const needing = { updates: update, challenge: cup, switches, "failed logins": segments, "names of teams": teams, "reports of letters": reports };
  const parts = { visits, accounts, ...needing };
  const isReady = !Object.values(parts).some(isOnItsWay);
  const attention = attentionOf({
    update: update.view ?? null,
    cup: cup.view ?? null,
    switches: switches.view?.switches ?? null,
    suspicious: segments.view?.suspiciousPlayers ?? null,
    teams: teams.view?.teams ?? null,
    reports: reports.view?.open ?? null
  });

  return (
    <>
      <PageHead title="Overview" />
      {isReady ? (
        <>
          <Unanswered parts={parts} />
          <div className="metrics">
            <VisitMetrics visits={visits.view} />
            <Metric label="New accounts, 7 days" value={accounts.view?.newUsers7d ?? null} href="/accounts" />
            <Metric label="Playing now" value={update.view?.activeHumans ?? null} />
            <Metric label="Coins in team banks" value={accounts.view?.bankCoins ?? null} href="/teams" />
          </div>
          <div className="columns">
            <section className="panel">{visits.view === undefined ? <p className="muted">Visits are unavailable.</p> : <DayBars label="Visits by day" days={daysOf(visits.view)} />}</section>
            <section className="panel">
              <h2>Needs a look</h2>
              <NeedsALook items={attention} isAllKnown={Object.values(needing).every(({ view }) => view !== undefined)} />
            </section>
          </div>
        </>
      ) : (
        <p className="muted">Loading…</p>
      )}
    </>
  );
}

function VisitMetrics({ visits }: { readonly visits: VisitSummary | undefined }) {
  const { visits: all, finished } = visits?.total ?? { visits: null, finished: null };
  return (
    <>
      <Metric label="Visits, 7 days" value={all} href="/visits" />
      <Metric label="Finished a game, 7 days" value={finished} href="/visits" />
    </>
  );
}

/** That there is nothing can be said only when every part has been heard. */
function NeedsALook({ items, isAllKnown }: { readonly items: readonly Attention[]; readonly isAllKnown: boolean }) {
  if (items.length > 0) return <AttentionList items={items} />;
  return <p className="muted">{isAllKnown ? "Nothing now." : "Not everything is known."}</p>;
}

function AttentionList({ items }: { readonly items: readonly Attention[] }) {
  return (
    <ul className="attention">
      {items.map(({ text, href, alarm }) => (
        <li key={text}>
          <Link href={href}>{text}</Link>
          {alarm ? <span className="badge state-halted">Alarm</span> : null}
        </li>
      ))}
    </ul>
  );
}
