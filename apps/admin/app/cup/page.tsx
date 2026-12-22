"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiCup, apiCupAction, apiSession } from "@/lib/api";
import { actionDoneText, actionPlan, actionReachedItsEnd, refusalText, type ActionPlan, type AdminCupOverview, type CupAction } from "@/lib/cup";

import { ConfirmDialog } from "../ConfirmDialog";
import { CupOverviewView, type CupNotice } from "./CupPanels";

/** How often the page reads the cup again while nobody is in a dialog: a cup night moves fast. */
const REFRESH_MS = 5_000;

interface Pending {
  readonly cupId: string;
  readonly plan: ActionPlan;
}

/**
 * The Weekly Cup (slice 6): the latest cups as the server sees them, the
 * conductor, the cup log, and the three actions for a night that goes wrong.
 * Every action asks first, in words that say what happens to the money; the
 * server decides whether it applies and audits it.
 */
export default function CupPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [overview, setOverview] = useState<AdminCupOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [done, setDone] = useState<CupNotice | null>(null);

  const load = useCallback(async () => {
    const answer = await apiCup();
    if (answer.ok) {
      setOverview(answer.overview);
      setLoadError(null);
    } else {
      setLoadError(refusalText(answer.error));
    }
  }, []);

  useEffect(() => {
    void apiSession().then(async (ok) => {
      if (!ok) {
        router.replace("/");
        return;
      }
      setReady(true);
      await load();
    });
  }, [router, load]);

  useEffect(() => {
    if (!ready || pending !== null) {
      return undefined;
    }
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [ready, pending, load]);

  function ask(cupId: string, action: CupAction): void {
    const cup = overview?.cups.find((row) => row.id === cupId);
    if (cup === undefined) {
      return;
    }
    setPending({ cupId, plan: actionPlan(cup, action) });
    setNote("");
    setActionError(null);
    setDone(null);
  }

  async function confirm(): Promise<void> {
    if (pending === null) {
      return;
    }
    setBusy(true);
    const { cupId, plan } = pending;
    const answer = await apiCupAction(cupId, plan.action, plan.needsNote ? note.trim() : undefined);
    setBusy(false);
    if (!answer.ok) {
      setActionError(refusalText(answer.error));
      await load();
      return;
    }
    setPending(null);
    setDone({ cupId, ok: actionReachedItsEnd(answer.result), text: actionDoneText(plan.action, answer.result) });
    await load();
  }

  if (!ready) {
    return (
      <div className="shell">
        <p className="muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="shell">
      <div className="row">
        <div>
          <h1>Weekly Challenge</h1>
          <p className="muted">The latest cups as the server sees them. Refreshes every 5 s.</p>
        </div>
        <nav className="navlinks">
          <Link href="/dashboard">Audit</Link>
          <Link href="/players">Players</Link>
          <Link href="/analytics">Analytics</Link>
          <Link href="/update">Updates</Link>
        </nav>
      </div>
      {loadError === null ? null : <p className="error notice">{loadError}</p>}
      {overview === null ? null : <CupOverviewView overview={overview} notice={done} onAction={(cup, action) => ask(cup.id, action)} />}
      {pending === null ? null : (
        <ConfirmDialog
          plan={pending.plan}
          note={note}
          onNote={setNote}
          busy={busy}
          error={actionError}
          onConfirm={() => void confirm()}
          onClose={() => setPending(null)}
        />
      )}
    </div>
  );
}
