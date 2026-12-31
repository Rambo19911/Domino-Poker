"use client";

import { useEffect, useState } from "react";

import { notDone } from "@/lib/answer";
import { apiCup, apiCupAction } from "@/lib/api";
import { actionDoneText, actionPlan, actionReachedItsEnd, refusalText, type ActionPlan, type CupAction } from "@/lib/cup";
import { useKnown } from "@/lib/useAnswer";
import { usePress } from "@/lib/usePress";

import { Answered } from "../Answered";
import { ConfirmDialog } from "../ConfirmDialog";
import { PageHead } from "../PageHead";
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
  const [known, load] = useKnown("", apiCup);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState("");
  const { status, press, clear } = usePress();
  const [done, setDone] = useState<CupNotice | null>(null);

  useEffect(() => void load(), [load]);

  useEffect(() => {
    if (pending !== null) {
      return undefined;
    }
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [pending, load]);

  function ask(cupId: string, action: CupAction): void {
    const cup = known.view?.cups.find((row) => row.id === cupId);
    if (cup === undefined) {
      return;
    }
    setPending({ cupId, plan: actionPlan(cup, action) });
    setNote("");
    clear();
    setDone(null);
  }

  async function confirm(): Promise<void> {
    if (pending === null) {
      return;
    }
    const { cupId, plan } = pending;
    await press(() => apiCupAction(cupId, plan.action, plan.needsNote ? note.trim() : undefined), {
      onDone: (result) => {
        const text = actionDoneText(plan.action, result);
        setPending(null);
        setDone({ cupId, ok: actionReachedItsEnd(result), text });
        return text;
      },
      whyNot: notDone("Go back to see.", refusalText),
      reload: load
    });
  }

  return (
    <>
      <PageHead title="Weekly Challenge">The latest cups as the server sees them. Refreshes every 5 s.</PageHead>
      <Answered known={known} refusalText={refusalText}>
        {(overview) => <CupOverviewView overview={overview} notice={done} onAction={(cup, action) => ask(cup.id, action)} />}
      </Answered>
      {pending === null ? null : (
        <ConfirmDialog
          plan={pending.plan}
          note={note}
          onNote={setNote}
          busy={status === "busy"}
          error={status === null || status === "busy" ? null : status.text}
          onConfirm={() => void confirm()}
          onClose={() => setPending(null)}
        />
      )}
    </>
  );
}
