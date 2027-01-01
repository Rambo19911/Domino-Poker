"use client";

import { LETTERS_CONFIG, type Reported } from "@domino-poker/shared";
import { useState, type FormEvent } from "react";

import type { NoAnswer } from "../../lib/friends/deeds";
import type { AppStrings } from "../../lib/i18n";
import { reportTalk } from "../../lib/letters/lettersApi";
import type { ReportedTalk } from "../../lib/letters/openedTalk";
import type { LetterTexts } from "../../lib/letters/texts";
import { useOneAtATime } from "../../lib/letters/useOneAtATime";
import { Dialog } from "../Dialog";
import { Button } from "../ui/Button";
import { TextField } from "../ui/TextField";

export interface ReportWindowProps extends ReportedTalk {
  readonly token: string;
  readonly labels: AppStrings;
  readonly t: LetterTexts;
  readonly playClick: () => void;
  readonly onClose: () => void;
}

const DONE = { reported: "reported", already: "alreadyReported" } as const satisfies Record<Reported["answer"], string>;
const isDone = (answer: Reported["answer"] | NoAnswer): answer is Reported["answer"] => answer in DONE;

/** The player tells the administrator of a talk, in their own words, and reads what the administrator will see of it. */
export function ReportWindow({ person: { name }, threadId, token, labels, t, playClick, onClose }: ReportWindowProps) {
  const [reason, setReason] = useState("");
  const { send, isBusy, said: answer } = useOneAtATime((words: string) => reportTalk(token, { threadId, reason: words }));
  const close = (): void => {
    playClick();
    onClose();
  };
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    playClick();
    void send(reason.trim());
  };
  return (
    <Dialog ariaLabelledBy="report-title" className="alertDialog askFirst ltReport" onEscape={close}>
      {answer !== null && isDone(answer) ? (
        <>
          <div role="status">
            <h2 id="report-title">{t(DONE[answer])}</h2>
          </div>
          <div className="dialogActions">
            <Button autoFocus variant="secondary" onClick={close}>{labels.close}</Button>
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <h2 id="report-title">{t("reportAsk", { name })}</h2>
          <p>{t("reportMeans", { count: LETTERS_CONFIG.reportedLetters })}</p>
          <TextField label={t("reportWhy")} autoComplete="off" data-autofocus="" value={reason} onChange={({ currentTarget }) => setReason([...currentTarget.value].slice(0, LETTERS_CONFIG.reasonLength).join(""))} />
          {answer === null ? null : <p className="personProblem" role="alert">{t(answer)}</p>}
          <div className="dialogActions">
            <Button variant="secondary" onClick={close}>{labels.cancel}</Button>
            <Button type="submit" variant="danger" disabled={reason.trim() === ""} aria-busy={isBusy || undefined}>{t("report")}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
