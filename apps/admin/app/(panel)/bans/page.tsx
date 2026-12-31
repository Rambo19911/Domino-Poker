"use client";

import { useCallback, useEffect, useState } from "react";

import { learn, NOTHING_KNOWN, type Known } from "@/lib/answer";
import { apiBanIp, apiListBans, apiRevokeBan, type Ban, type BanKind } from "@/lib/api";

import { Answered } from "../Answered";
import { PageHead } from "../PageHead";
import { Pager } from "../Pager";
import { BansTable } from "./BansTable";

/** The most the server gives at once. */
const PAGE_SIZE = 100;

/** One page of the list, and the moment it was asked for, against which a ban has expired or not. */
interface Listed {
  readonly bans: readonly Ban[];
  readonly hasNext: boolean;
  readonly at: number;
}

/**
 * Bans (Phase 3.1): active + historical (newest first) with a revoke action, plus an IP-ban
 * form. Account bans are created from a player's page.
 */
export default function BansPage() {
  const [page, setPage] = useState(0);
  const [listed, setListed] = useState<Known<Listed>>(NOTHING_KNOWN);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (asked: number) => {
    setLoading(true);
    let found = asked;
    let answer = await apiListBans(PAGE_SIZE, found * PAGE_SIZE);
    // Nothing there: the last full page had no next one, or accounts were deleted together with their bans.
    while (answer.kind === "view" && answer.view.bans.length === 0 && found > 0) {
      found -= 1;
      answer = await apiListBans(PAGE_SIZE, found * PAGE_SIZE);
    }
    const said = answer.kind === "view" ? { ...answer, view: { ...answer.view, hasNext: found === asked && answer.view.bans.length === PAGE_SIZE, at: Date.now() } } : answer;
    setListed((before) => learn(before, said, String(found)));
    setPage(found);
    setLoading(false);
  }, []);
  useEffect(() => void load(0), [load]);

  return (
    <>
      <PageHead title="Bans" />
      <IpBanPanel onChanged={() => load(0)} />
      <div className="panel">
        <h2>All bans</h2>
        <Answered known={listed}>
          {({ bans, at }) => (bans.length === 0 ? <p className="muted">No bans recorded.</p> : <BansTable bans={bans} now={at} onRevoke={(id) => void apiRevokeBan(id).then(() => load(page))} />)}
        </Answered>
      </div>
      <Pager page={page} hasNext={listed.view?.hasNext === true} busy={loading} onPage={(next) => void load(next)} />
    </>
  );
}

/** IP-ban form (additional signal; blocks new logins + WS from the IP). */
function IpBanPanel({ onChanged }: { onChanged: () => Promise<void> }) {
  const [ip, setIp] = useState("");
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<BanKind>("permanent");
  const [days, setDays] = useState("7");
  const [status, setStatus] = useState<
    { kind: "idle" | "busy" } | { kind: "ok"; msg: string } | { kind: "err"; msg: string }
  >({ kind: "idle" });

  async function ban(): Promise<void> {
    if (ip.trim() === "" || reason.trim() === "") {
      setStatus({ kind: "err", msg: "IP and reason are required." });
      return;
    }
    const input: { ip: string; reason: string; kind: BanKind; durationDays?: number } = {
      ip: ip.trim(),
      reason: reason.trim(),
      kind
    };
    if (kind === "temporary") {
      const d = Number(days);
      if (!Number.isInteger(d) || d < 1) {
        setStatus({ kind: "err", msg: "Duration (days) must be a positive integer." });
        return;
      }
      input.durationDays = d;
    }
    setStatus({ kind: "busy" });
    const res = await apiBanIp(input);
    if (res.ok) {
      setStatus({ kind: "ok", msg: "IP banned." });
      setIp("");
      setReason("");
      await onChanged();
    } else {
      setStatus({
        kind: "err",
        msg: res.error === "already_banned" ? "IP is already banned." : `Failed: ${res.error}`
      });
    }
  }

  return (
    <div className="panel">
      <h2>Ban an IP</h2>
      <div className="formGrid">
        <label>
          IP address
          <input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="e.g. 203.0.113.7" />
        </label>
        <label>
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <label>
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value as BanKind)}>
            <option value="permanent">Permanent</option>
            <option value="temporary">Temporary</option>
          </select>
        </label>
        {kind === "temporary" ? (
          <label>
            Duration (days)
            <input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" />
          </label>
        ) : null}
      </div>
      <button type="button" className="danger" onClick={() => void ban()} disabled={status.kind === "busy"}>
        Ban IP
      </button>
      {status.kind === "busy" ? <p className="muted">Working…</p> : null}
      {status.kind === "ok" ? <p className="ok">{status.msg}</p> : null}
      {status.kind === "err" ? <p className="error">{status.msg}</p> : null}
    </div>
  );
}
