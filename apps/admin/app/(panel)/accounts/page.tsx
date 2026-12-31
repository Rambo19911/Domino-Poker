"use client";

import Link from "next/link";
import { useState } from "react";

import { isOnItsWay, learn, NOTHING_KNOWN, type Known } from "@/lib/answer";
import {
  apiActivityCsv,
  apiAnalyticsActivity,
  apiAnalyticsLeaderboard,
  apiAnalyticsOverview,
  apiAnalyticsSegments,
  type ActivityDay,
  type AnalyticsOverview,
  type AnalyticsSegments,
  type LeaderboardView
} from "@/lib/api";
import { downloadText } from "@/lib/download";
import { playerHref } from "@/lib/format";
import { useAnswer } from "@/lib/useAnswer";

import { Unanswered } from "../Answered";
import { DayBars } from "../DayBars";
import { Metric } from "../Metric";
import { PageHead } from "../PageHead";

/** Who registered and who comes back (Phase 4A, read-only). Guests have no account: they are in Visits. */
export default function AccountsPage() {
  const [overview] = useAnswer("", apiAnalyticsOverview);
  const [activity] = useAnswer("", () => apiAnalyticsActivity(30));
  const [segments] = useAnswer("", apiAnalyticsSegments);
  const [leaderboard] = useAnswer("", apiAnalyticsLeaderboard);
  const parts = { numbers: overview, "daily activity": activity, segments, leaderboard };
  const isReady = !Object.values(parts).some(isOnItsWay);

  return (
    <>
      <PageHead title="Accounts">“Active” = an account that logged in or was made in the window.</PageHead>
      {isReady ? (
        <>
          <Unanswered parts={parts} />
          <div className="metrics">
            {NUMBERS.map(({ name, label }) => (
              <Metric key={name} label={label} value={overview.view?.[name] ?? null} />
            ))}
          </div>
          <div className="columns">
            <ActivityPanel activity={activity.view?.days} />
            <SegmentsPanel segments={segments.view} />
            <LeaderboardPanel leaderboard={leaderboard.view} />
          </div>
        </>
      ) : (
        <p className="muted">Loading…</p>
      )}
    </>
  );
}

const NUMBERS: readonly { readonly name: keyof AnalyticsOverview; readonly label: string }[] = [
  { name: "totalUsers", label: "Total users" },
  { name: "newUsers7d", label: "New (7d)" },
  { name: "newUsers30d", label: "New (30d)" },
  { name: "activeUsers7d", label: "Active (7d)" },
  { name: "activeUsers30d", label: "Active (30d)" },
  { name: "totalMatches", label: "Matches" },
  { name: "activeBans", label: "Active bans" }
];

/** What a panel below says without data: why stands at the top of the page. */
const UNAVAILABLE = <p className="muted">Unavailable.</p>;

function ActivityPanel({ activity }: { readonly activity: readonly ActivityDay[] | undefined }) {
  const [csv, setCsv] = useState<Known<string>>(NOTHING_KNOWN);
  async function download(): Promise<void> {
    const answer = await apiActivityCsv(30);
    setCsv(learn(NOTHING_KNOWN, answer));
    if (answer.kind === "view") downloadText("activity.csv", answer.view, "text/csv");
  }
  return (
    <section className="panel">
      <div className="row">
        <h2>Daily activity, 30 days</h2>
        <button type="button" className="secondary" onClick={() => void download()}>
          Download CSV
        </button>
      </div>
      <Unanswered parts={{ file: csv }} />
      {activity === undefined ? UNAVAILABLE : <Activity activity={activity} />}
    </section>
  );
}

function Activity({ activity }: { readonly activity: readonly ActivityDay[] }) {
  return (
    <>
      <DayBars label="Logins" days={activity.map(({ date, logins }) => ({ day: date, value: logins }))} />
      <DayBars label="Registrations" days={activity.map(({ date, registrations }) => ({ day: date, value: registrations }))} />
      <details>
        <summary>As a table</summary>
        <table>
          <thead>
            <tr>
              <th>Date (UTC)</th>
              <th>Registrations</th>
              <th>Logins</th>
            </tr>
          </thead>
          <tbody>
            {activity.map((d) => (
              <tr key={d.date}>
                <td>{d.date}</td>
                <td>{d.registrations}</td>
                <td>{d.logins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function SegmentsPanel({ segments }: { readonly segments: AnalyticsSegments | undefined }) {
  return (
    <section className="panel">
      <h2>Segments</h2>
      {segments === undefined ? UNAVAILABLE : <Segments segments={segments} />}
    </section>
  );
}

function Segments({ segments }: { readonly segments: AnalyticsSegments }) {
  return (
    <>
      <SegmentList title="New (7d)" rows={segments.newPlayers.map((p) => ({ id: p.id, label: p.username }))} />
      <SegmentList title="Inactive (no login 30d)" rows={segments.inactivePlayers.map((p) => ({ id: p.id, label: p.username }))} />
      <SegmentList
        title="Suspicious (≥5 failed logins 7d)"
        rows={segments.suspiciousPlayers.map((p) => ({ id: p.id, label: `${p.username} (${p.failedAttempts} failed)` }))}
      />
      <Breakdown
        title="By country (30d)"
        rows={segments.countries.map((b) => ({ label: b.key, count: b.count }))}
      />
      <Breakdown
        title="By platform (30d)"
        rows={segments.platforms.map((b) => ({ label: PLATFORM_LABELS[b.key] ?? b.key, count: b.count }))}
      />
      {segments.geoTruncated ? (
        <p className="muted">Country/platform counts are partial (data cap reached).</p>
      ) : null}
      <p className="muted">
        Country/platform = unique players by successful logins in the last 30 days; a player active from
        multiple countries or devices counts in each.
      </p>
    </>
  );
}

const FIRST_PLACES = 10;

function LeaderboardPanel({ leaderboard }: { readonly leaderboard: LeaderboardView | undefined }) {
  return (
    <section className="panel">
      <h2>Leaderboard</h2>
      {leaderboard === undefined ? (
        UNAVAILABLE
      ) : (
        <>
          <p className="muted">{`Read-only. Config: min games ${leaderboard.config.minGames}, size ${leaderboard.config.size}.`}</p>
          <Places entries={leaderboard.leaderboard?.entries ?? []} />
        </>
      )}
    </section>
  );
}

function Places({ entries }: { readonly entries: NonNullable<LeaderboardView["leaderboard"]>["entries"] }) {
  const [isWhole, setIsWhole] = useState(false);
  if (entries.length === 0) return <p className="muted">No ranked players yet.</p>;
  const shown = isWhole ? entries : entries.slice(0, FIRST_PLACES);
  return (
    <>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Player</th>
            <th>W/L</th>
            <th>Win rate</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ rank, username, wins, losses, winRate }) => (
            <tr key={rank}>
              <td>{rank}</td>
              <td>{username}</td>
              <td>{`${wins}/${losses}`}</td>
              <td>{`${Math.round(winRate * 100)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length === entries.length ? null : (
        <button type="button" className="secondary more" onClick={() => setIsWhole(true)}>
          {`Show all ${entries.length}`}
        </button>
      )}
    </>
  );
}

const PLATFORM_LABELS: Record<string, string> = {
  mobile: "Mobile",
  desktop: "Desktop",
  other: "Other"
};

function Breakdown({ title, rows }: { title: string; rows: ReadonlyArray<{ label: string; count: number }> }) {
  return (
    <div className="segment">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">No data.</p>
      ) : (
        <table>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td>{r.count.toLocaleString("en-US")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function SegmentList({ title, rows }: { title: string; rows: ReadonlyArray<{ id: string; label: string }> }) {
  return (
    <div className="segment">
      <h3>{title}</h3>
      {rows.length === 0 ? (
        <p className="muted">None.</p>
      ) : (
        <ul className="seglist">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={playerHref(r.id)}>{r.label}</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
