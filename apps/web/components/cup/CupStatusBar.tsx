"use client";

import type { CupCommand } from "../../lib/cup/cupApi";
import type { CupTexts } from "../../lib/cup/texts";
import type { CupPending } from "../../lib/cup/useCup";
import type { YouAction, YouBar } from "../../lib/cup/youBar";
import { Button } from "../ui/Button";

import { clockText, Countdown } from "../Countdown";
import { CupOwnAvatar } from "./CupPlayerAvatar";

/** The command a bar action sends by itself; the others open something first. */
const SENDS: Partial<Record<YouAction, CupCommand>> = { "check-in": "check-in" };

/**
 * The "what happens to me" bar: who looks, what their place in the cup is, the
 * time that matters, and the one thing they can do. The words are a live
 * region; the running clock is not. A phone shows the short word in place of
 * the words, which stay for assistive technology (styles/cup.css).
 */
export function CupStatusBar({
  bar,
  viewer,
  t,
  now,
  pending,
  problem,
  onAction
}: {
  readonly bar: YouBar;
  /** The signed-in account, or null for a guest. */
  readonly viewer: { readonly name: string; readonly avatarSrc: string } | null;
  readonly t: CupTexts;
  readonly now: () => number;
  readonly pending: CupPending | null;
  /** Why the last command did nothing, in words. */
  readonly problem: string | null;
  readonly onAction: (action: YouAction) => void;
}) {
  const action = bar.action;
  return (
    <div className="cupYou" data-tone={bar.tone}>
      {viewer !== null ? <CupOwnAvatar src={viewer.avatarSrc} size={38} /> : null}
      <div className="cupYouWords" role="status">
        <b>{bar.title}</b>
        <span>{bar.line}</span>
      </div>
      {bar.short !== null ? (
        <b className="cupYouShort" aria-hidden="true">
          {bar.short}
        </b>
      ) : null}
      {bar.fact !== null ? (
        <span className="cupYouFact">
          <small>{bar.fact.label}</small>
          <b>{bar.fact.value}</b>
        </span>
      ) : null}
      {bar.countdown !== null ? (
        <span className="cupYouTimer" role="timer" aria-label={bar.countdown.label}>
          <small aria-hidden="true">{bar.countdown.label}</small>
          <b>
            <Countdown until={bar.countdown.until} now={now}>
              {(parts) => clockText(parts, (days) => t("daysShort", { days }))}
            </Countdown>
          </b>
        </span>
      ) : null}
      {action !== null ? (
        <Button
          className="cupAction"
          variant={action.quiet ? "text" : "secondary"}
          data-quiet={action.quiet || undefined}
          data-action={action.kind}
          loading={pending !== null && SENDS[action.kind] === pending}
          disabled={pending !== null}
          onClick={() => onAction(action.kind)}
        >
          {action.label}
        </Button>
      ) : null}
      {problem !== null ? (
        <p className="cupProblem" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
