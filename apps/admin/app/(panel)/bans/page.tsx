"use client";

import { useCallback, useEffect, useState } from "react";

import { learn, notDone, NOTHING_KNOWN, OPEN_AGAIN, type Known } from "@/lib/answer";
import { apiBanIp, apiListBans, apiRevokeBan, type Ban, type BanInput, type BanKind } from "@/lib/api";
import { usePress } from "@/lib/usePress";

import { Answered } from "../Answered";
import { PageHead } from "../PageHead";
import { Pager } from "../Pager";
import { StatusLine } from "../StatusLine";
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
  const { status, press } = usePress();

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
  const revoke = (id: string): Promise<void> => press(() => apiRevokeBan(id), { onDone: () => "Ban revoked.", whyNot: notDone(OPEN_AGAIN), reload: () => load(page) });

  return (
    <>
      <PageHead title="Bans" />
      <IpBanPanel onChanged={() => load(0)} />
      <div className="panel">
        <h2>All bans</h2>
        <StatusLine status={status} />
        <Answered known={listed}>
          {({ bans, at }) => (bans.length === 0 ? <p className="muted">No bans recorded.</p> : <BansTable bans={bans} now={at} isBusy={status === "busy"} onRevoke={(id) => void revoke(id)} />)}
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
  const { status, press, complain } = usePress();

  async function ban(): Promise<void> {
    if (ip.trim() === "" || reason.trim() === "") {
      complain("IP and reason are required.");
      return;
    }
    const d = Number(days);
    if (kind === "temporary" && (!Number.isInteger(d) || d < 1)) {
      complain("Duration (days) must be a positive integer.");
      return;
    }
    const input: BanInput = { reason: reason.trim(), kind, ...(kind === "temporary" ? { durationDays: d } : {}) };
    await press(() => apiBanIp({ ip: ip.trim(), ...input }), {
      onDone: () => {
        setIp("");
        setReason("");
        return "IP banned.";
      },
      whyNot: notDone(OPEN_AGAIN, (code) => (code === "already_banned" ? "IP is already banned." : `Failed: ${code}`)),
      reload: onChanged
    });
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
      <button type="button" className="danger" onClick={() => void ban()} disabled={status === "busy"}>
        Ban IP
      </button>
      <StatusLine status={status} />
    </div>
  );
}
