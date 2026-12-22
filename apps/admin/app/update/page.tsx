"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { apiUpdate, apiUpdateAction } from "@/lib/api";
import { pollWhileVisible } from "@/lib/poll";
import { buttonsOf, learn, NOTHING_KNOWN, planOf, refusalText, serverTime, type UpdateAction, type UpdateAnswer } from "@/lib/update";

import { ConfirmDialog } from "../ConfirmDialog";
import { UpdateView } from "./UpdatePanels";

const REFRESH_MS = 3_000;
/** Twice a second, so that no second of a countdown is skipped. */
const TICK_MS = 500;

const NO_ANSWER = "The server did not answer, so it is not known whether this was done. The page shows it as soon as the server is back.";

/**
 * The update service (slice U6): what waits, what players see of it, and the
 * three buttons. It keeps asking while the server is restarted under it, also
 * with a dialog open: what the dialog says is made from the last answer.
 */
export default function UpdatePage() {
  const router = useRouter();
  const [known, setKnown] = useState(NOTHING_KNOWN);
  const [stopwatch, setStopwatch] = useState(0);
  const [asked, setAsked] = useState<UpdateAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  /** Questions are numbered, so that a slow answer never takes the place of a newer one. */
  const questions = useRef({ last: 0, answered: 0 });

  const ask = useCallback(
    async (question: () => Promise<UpdateAnswer>): Promise<UpdateAnswer> => {
      const number = (questions.current.last += 1);
      const answer = await question();
      // A button that is refused says so in its dialog; it says nothing about the page.
      if (number > questions.current.answered && (answer.kind !== "refused" || question === apiUpdate)) {
        questions.current.answered = number;
        const at = performance.now();
        setKnown((before) => learn(before, answer, at));
        setStopwatch(at);
      }
      if (answer.kind === "signed_out") {
        router.replace("/");
      }
      return answer;
    },
    [router]
  );

  useEffect(() => pollWhileVisible(async () => void (await ask(apiUpdate)), REFRESH_MS), [ask]);
  useEffect(() => {
    const timer = setInterval(() => setStopwatch(performance.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  function open(action: UpdateAction): void {
    setAsked(action);
    setActionError(null);
  }

  async function confirm(action: UpdateAction): Promise<void> {
    setBusy(true);
    setActionError(null);
    const answer = await ask(() => apiUpdateAction(action));
    setBusy(false);
    if (answer.kind === "view") {
      setAsked(null);
    } else if (answer.kind !== "signed_out") {
      setActionError(answer.kind === "away" ? NO_ANSWER : refusalText(answer.error));
    }
  }

  const { view, at } = known;
  return (
    <div className="shell">
      <div className="row">
        <div>
          <h1>Updates</h1>
          <p className="muted">
            The release that waits, and what players see of it.{view === null ? "" : ` Times are ${view.timeZone}.`}
          </p>
        </div>
        <nav className="navlinks">
          <Link href="/players">Players</Link>
          <Link href="/bans">Bans</Link>
          <Link href="/moderation">Moderation</Link>
          <Link href="/analytics">Analytics</Link>
          <Link href="/cup">Challenge</Link>
          <Link href="/dashboard">Audit</Link>
        </nav>
      </div>
      {known === NOTHING_KNOWN ? <p className="muted">Loading…</p> : null}
      <UpdateView known={known} stopwatch={stopwatch} onAction={open} />
      {asked === null || view === null ? null : (
        <ConfirmDialog
          plan={planOf(asked, view)}
          busy={busy}
          blocked={actionError === null ? buttonsOf(view, serverTime(view, at, stopwatch))[asked].blocked : null}
          error={actionError}
          onConfirm={() => void confirm(asked)}
          onClose={() => setAsked(null)}
        />
      )}
    </div>
  );
}
