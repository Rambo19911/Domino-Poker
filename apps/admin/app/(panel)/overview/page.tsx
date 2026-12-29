"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { apiAnalyticsOverview, apiAnalyticsSegments, apiAnalyticsVisits, apiCup, apiSwitches, apiTeamsToMend, apiUpdate, type AnalyticsOverview, type VisitSummary } from "@/lib/api";
import { attentionOf, type Attention } from "@/lib/attention";
import type { AdminUpdate } from "@/lib/update";
import { pollWhileVisible } from "@/lib/poll";

import { DayBars } from "../DayBars";
import { Metric } from "../Metric";
import { PageHead } from "../PageHead";
import { daysOf } from "../visits/VisitsPanel";

const REFRESH_MS = 30_000;

/** `null` in a part: the server did not say. */
interface Seen {
  readonly visits: VisitSummary | null;
  readonly accounts: AnalyticsOverview | null;
  readonly update: AdminUpdate | null;
  readonly attention: readonly Attention[];
}

async function look(): Promise<Seen> {
  const [visits, accounts, segments, cup, answer, parts, toMend] = await Promise.all([
    apiAnalyticsVisits(7, ""),
    apiAnalyticsOverview(),
    apiAnalyticsSegments(),
    apiCup(),
    apiUpdate(),
    apiSwitches(),
    apiTeamsToMend()
  ]);
  const update = answer.kind === "view" ? answer.view : null;
  const switches = parts.kind === "view" ? parts.view.switches : [];
  const teams = toMend.kind === "view" ? toMend.view.teams : [];
  return { visits, accounts, update, attention: attentionOf({ update, cup: cup.ok ? cup.overview : null, switches, suspicious: segments?.suspiciousPlayers ?? [], teams }) };
}

/** The first page after the sign-in: how it goes, and what to look at. */
export default function OverviewPage() {
  const [seen, setSeen] = useState<Seen | null>(null);
  // What was seen last stays while the server does not answer.
  useEffect(() => pollWhileVisible(() => look().then(setSeen, () => undefined), REFRESH_MS), []);

  return (
    <>
      <PageHead title="Overview" />
      {seen === null ? <p className="muted">Loading…</p> : <Overview {...seen} />}
    </>
  );
}

function Overview({ visits, accounts, update, attention }: Seen) {
  return (
    <>
      <div className="metrics">
        <VisitMetrics visits={visits} />
        <Metric label="New accounts, 7 days" value={accounts?.newUsers7d ?? null} href="/accounts" />
        <Metric label="Playing now" value={update?.activeHumans ?? null} />
        <Metric label="Coins in team banks" value={accounts?.bankCoins ?? null} href="/teams" />
      </div>
      <div className="columns">
        <section className="panel">{visits === null ? <p className="muted">Visits are unavailable.</p> : <DayBars label="Visits by day" days={daysOf(visits)} />}</section>
        <section className="panel">
          <h2>Needs a look</h2>
          {attention.length === 0 ? <p className="muted">Nothing now.</p> : <AttentionList items={attention} />}
        </section>
      </div>
    </>
  );
}

function VisitMetrics({ visits }: Pick<Seen, "visits">) {
  const { visits: all, finished } = visits?.total ?? { visits: null, finished: null };
  return (
    <>
      <Metric label="Visits, 7 days" value={all} href="/visits" />
      <Metric label="Finished a game, 7 days" value={finished} href="/visits" />
    </>
  );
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
