import Link from "next/link";

import {
  coins,
  namesOf,
  OUTAGE_TEXT,
  refusalText,
  settlementText,
  STATE_LABELS,
  type AdminCup,
  type AdminCupOverview,
  type CupAction,
  type CupDonation,
  type CupEntry,
  type LiveTable
} from "@/lib/cup";

/**
 * The Weekly Cup page's panels: what `GET /admin/cup` answered, drawn. They
 * hold no state and fetch nothing; the page passes the overview in and is told
 * which action the admin asked for. Stages and tables are numbered as the
 * server's log numbers them (from 0), so a log line and a row can be matched.
 */

export function formatUtc(ms: number): string {
  return `${new Date(ms).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

function ago(now: number, at: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1_000));
  if (seconds < 120) {
    return `${seconds} s ago`;
  }
  return seconds < 7_200 ? `${Math.round(seconds / 60)} min ago` : formatUtc(at);
}

const CANCEL_REASONS: Readonly<Record<string, string>> = {
  admin: "Cancelled by the admin",
  below_min_field: "Cancelled at its start: fewer than the smallest field checked in",
  start_missed: "Cancelled: its start was missed while the server was down",
  server_down: "Cancelled: no server could conduct it for too long"
};

/** What the last action said, shown in the cup it was done to. */
export interface CupNotice {
  readonly cupId: string;
  readonly ok: boolean;
  readonly text: string;
}

export function CupOverviewView({
  overview,
  notice,
  onAction
}: {
  readonly overview: AdminCupOverview;
  readonly notice?: CupNotice | null;
  readonly onAction: (cup: AdminCup, action: CupAction) => void;
}) {
  return (
    <>
      <ServerPanel overview={overview} />
      {overview.cups.length === 0 ? (
        <div className="panel">
          <p className="muted">No cup yet.</p>
        </div>
      ) : (
        overview.cups.map((cup, index) => (
          <CupPanel key={cup.id} cup={cup} open={index === 0 || notice?.cupId === cup.id} notice={notice?.cupId === cup.id ? notice : null} onAction={onAction} />
        ))
      )}
    </>
  );
}

function ServerPanel({ overview }: { readonly overview: AdminCupOverview }) {
  const { conductor, journal, now } = overview;
  return (
    <div className="panel">
      <h2>Server</h2>
      <dl className="kv">
        <dt>Conductor</dt>
        <dd>
          {conductor.owner === null ? (
            "No server has conducted a cup yet."
          ) : (
            <>
              <span className={conductor.outage === "none" ? "ok" : "error"}>{OUTAGE_TEXT[conductor.outage]}</span>{" "}
              {conductor.here ? "on this server" : `on another server (${conductor.owner})`}
            </>
          )}
        </dd>
        {conductor.aliveAt === null ? null : (
          <>
            <dt>Last heartbeat</dt>
            <dd>{ago(now, conductor.aliveAt)}</dd>
          </>
        )}
      </dl>
      <h3>Cup log</h3>
      <dl className="counters">
        <Counter label="Stops" value={journal.counts.stop} alarm />
        <Counter label="Stuck tables" value={journal.counts.stall} alarm />
        <Counter label="Failures" value={journal.counts.failure} alarm />
        <Counter label="Waits" value={journal.counts.wait} alarm />
        <Counter label="Recoveries" value={journal.counts.recovery} alarm={false} />
      </dl>
      <p className="muted small">Counted by this server since {formatUtc(journal.since)}; a restart starts again from zero.</p>
      {journal.recent.length === 0 ? (
        <p className="muted small">No cup log lines yet.</p>
      ) : (
        <div className="tableWrap">
          <table>
            <tbody>
              {journal.recent.map((event, index) => (
                <tr key={`${event.at}-${index}`} className={event.kind === "stop" || event.kind === "failure" ? "rowDanger" : undefined}>
                  <td className="nowrap">{formatUtc(event.at).slice(11)}</td>
                  <td>{event.kind}</td>
                  <td>
                    <code>{event.line}</code>
                    {event.repeats > 1 ? <span className="muted small"> ×{event.repeats}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Counter({ label, value, alarm }: { readonly label: string; readonly value: number; readonly alarm: boolean }) {
  return (
    <div className={alarm && value > 0 ? "counter hot" : "counter"}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

const ACTION_BUTTONS: readonly { readonly action: CupAction; readonly key: keyof AdminCup["actions"]; readonly label: string; readonly className: string }[] = [
  { action: "resume", key: "resume", label: "Resume", className: "" },
  { action: "retry-settlement", key: "retrySettlement", label: "Retry settlement", className: "" },
  { action: "cancel", key: "cancel", label: "Cancel cup", className: "danger" }
];

const OVER = new Set(["paid", "cancelled", "refunded"]);

function CupPanel({
  cup,
  open,
  notice,
  onAction
}: {
  readonly cup: AdminCup;
  readonly open: boolean;
  readonly notice: CupNotice | null;
  readonly onAction: (cup: AdminCup, action: CupAction) => void;
}) {
  const names = namesOf(cup);
  const allowed = ACTION_BUTTONS.filter((button) => cup.actions[button.key].allowed);
  const cancel = cup.actions.cancel;
  const settlementAlarm = cup.settlement?.kind === "wait" || cup.settlement?.kind === "wait_donations" || cup.settlement?.kind === "stop";
  return (
    <details className="panel cupPanel" open={open}>
      <summary className="cupHead">
        <span className="cupId">{cup.id}</span>
        <span className={`badge state-${cup.state}`}>{STATE_LABELS[cup.state]}</span>
        {cup.halted === null ? null : <span className="badge state-halted">Stopped</span>}
        <span className="muted small">
          {cup.localStart} {cup.timeZone} · {cup.entries} entries · pool {coins(cup.prizePool)}
        </span>
      </summary>

      {cup.halted === null ? null : <div className="alert danger">Stopped by the server: {cup.halted}</div>}
      {cup.cancelReason === null ? null : <p>{CANCEL_REASONS[cup.cancelReason] ?? `Cancelled (${cup.cancelReason})`}</p>}
      {cup.settlement === null ? null : <div className={settlementAlarm ? "alert warn" : "alert"}>{settlementText(cup.settlement, names)}</div>}

      {notice === null ? null : <p className={notice.ok ? "ok notice" : "error notice"}>{notice.text}</p>}
      {allowed.length === 0 ? null : (
        <div className="btnRow">
          {allowed.map((button) => (
            <button key={button.action} type="button" className={button.className} onClick={() => onAction(cup, button.action)}>
              {button.label}
            </button>
          ))}
        </div>
      )}
      {!cancel.allowed && !OVER.has(cup.state) ? <p className="muted small">Cancel does not apply: {refusalText(cancel.reason)}</p> : null}

      <dl className="kv cupFacts">
        <dt>Start</dt>
        <dd>{formatUtc(cup.startsAt)}</dd>
        <dt>Entries</dt>
        <dd>{cup.entries}</dd>
        <dt>Checked in</dt>
        <dd>{cup.checkedIn}</dd>
        <dt>No-shows</dt>
        <dd>{cup.noShows}</dd>
        <dt>Field</dt>
        <dd>{cup.fieldSize ?? "not drawn yet"}</dd>
        <dt>Prize pool</dt>
        <dd>{coins(cup.prizePool)}</dd>
        <dt>Prizes</dt>
        <dd>{cup.prizes.map(coins).join(" · ")}</dd>
        <dt>Fees held</dt>
        <dd>
          {coins(cup.money.held)} ({cup.money.feesHeld} fees)
        </dd>
        <dt>Fees returned</dt>
        <dd>{coins(cup.money.refunded)}</dd>
        <dt>Prizes paid</dt>
        <dd>{coins(cup.money.prizesPaid)}</dd>
        {cup.donations === undefined ? null : (
          <>
            <dt>Donated</dt>
            <dd>
              {coins(cup.donations.given)} ({cup.donations.list.length} {cup.donations.list.length === 1 ? "donation" : "donations"})
            </dd>
            <dt>Donated, in the pool</dt>
            <dd>{coins(cup.donations.inPool)}</dd>
            <dt>Donated, burned</dt>
            <dd>{coins(cup.donations.burned)}</dd>
            <dt>Donated, returned</dt>
            <dd>{coins(cup.donations.returned)}</dd>
          </>
        )}
        <dt>Seed commitment</dt>
        <dd className={cup.seedCommitment === null ? "muted" : "hash"}>{cup.seedCommitment ?? "none yet (drawn when check-in opens)"}</dd>
        <dt>Seed</dt>
        <dd className={cup.seed === null ? "muted" : "hash"}>{cup.seed ?? "hidden until the cup is over"}</dd>
      </dl>

      {cup.stages.length === 0 ? null : (
        <>
          <h3>Stages</h3>
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Stage</th>
                  <th>Rule</th>
                  <th>Players</th>
                  <th>Tables done</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {cup.stages.map((stage) => (
                  <tr key={stage.index}>
                    <td>Stage {stage.index}</td>
                    <td>{stage.rule}</td>
                    <td>{stage.players} players</td>
                    <td>
                      {stage.tablesDone} / {stage.tables}
                    </td>
                    <td>{stage.state}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {cup.live.length === 0 ? null : (
        <>
          <h3>Live tables on this server</h3>
          <div className="tableWrap">
            <table>
              <tbody>
                {cup.live.map((table) => (
                  <tr key={`${table.stage}/${table.tableNo}`} className={table.stalled !== null || table.paused ? "rowDanger" : undefined}>
                    <td>
                      Table {table.stage}/{table.tableNo}
                    </td>
                    <td>{table.moment}</td>
                    <td>round {table.round}</td>
                    <td>{table.watchers} watching</td>
                    <td>{tableHealth(table)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {cup.donations === undefined ? null : <Donations donations={cup.donations.list} />}
      <Entries entries={cup.entryList} names={names} />
    </details>
  );
}

function tableHealth(table: LiveTable): string {
  if (table.paused) {
    return "paused: cannot save";
  }
  return table.stalled === null ? "ok" : `stuck ${Math.round(table.stalled.overdueMs / 1_000)} s past its ${table.stalled.on}`;
}

function Donations({ donations }: { readonly donations: readonly CupDonation[] }) {
  return (
    <>
      <h3>Donations ({donations.length})</h3>
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Amount</th>
              <th>State</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {donations.map((donation, index) => (
              <tr key={index}>
                <td>{donation.userId === null ? donation.name : <Link href={`/players/${encodeURIComponent(donation.userId)}`}>{donation.name}</Link>}</td>
                <td>{coins(donation.amount)}</td>
                <td>{donation.state}</td>
                <td className="nowrap">{formatUtc(donation.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Entries({ entries, names }: { readonly entries: readonly CupEntry[]; readonly names: ReadonlyMap<string, string> }) {
  if (entries.length === 0) {
    return <p className="muted small">No entries.</p>;
  }
  const flagged = entries.filter((entry) => entry.sharedIp !== null).length;
  return (
    <>
      <h3>Entries ({entries.length})</h3>
      {flagged === 0 ? null : (
        <p className="muted small">{flagged} entries share an address with another entry. A flag only: nothing is done about it automatically.</p>
      )}
      <div className="tableWrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>State</th>
              <th>Place</th>
              <th>Prize</th>
              <th>Flag</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.userId}>
                <td>
                  <Link href={`/players/${encodeURIComponent(entry.userId)}`}>{entry.name}</Link>
                </td>
                <td>
                  {entry.state}
                  {entry.attempt > 1 ? ` (attempt ${entry.attempt})` : ""}
                </td>
                <td>{entry.finalPlace !== null ? `#${entry.finalPlace}` : entry.outStage !== null ? `out in stage ${entry.outStage}` : ""}</td>
                <td>{entry.prize === null ? "" : coins(entry.prize)}</td>
                <td>{entry.sharedIp === null ? "" : <SharedIp flag={entry.sharedIp} names={names} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SharedIp({ flag, names }: { readonly flag: NonNullable<CupEntry["sharedIp"]>; readonly names: ReadonlyMap<string, string> }) {
  const others = flag.with.map((userId) => `${names.get(userId) ?? userId}${flag.sameTable.includes(userId) ? ", same table" : ""}`);
  return (
    <span className="flag">
      Shared IP {flag.ips.join(", ")} with {others.join("; ")}
    </span>
  );
}
