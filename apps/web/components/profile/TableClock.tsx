"use client";

import type { AppStrings } from "../../lib/i18n";
import type { TurnClock } from "../../lib/profile/tablePlay";
import type { CountdownParts } from "../../lib/text/format";
import { Countdown } from "../Countdown";

/** The clock of the turn that runs while a player's window stands over the table: whose it is, and the seconds left. */
export function TableClock({ labels: t, clock }: { readonly labels: AppStrings; readonly clock: TurnClock | null | undefined }) {
  if (clock == null) return null;
  return (
    <p className="windowClock" data-own={clock.name === null || undefined} role="timer">
      <span className="windowClockName">{clock.name ?? t.yourTurn}</span>
      <b>
        <Countdown until={clock.until} now={Date.now}>
          {secondsLeft}
        </Countdown>
      </b>
    </p>
  );
}

const secondsLeft = ({ minutes, seconds }: CountdownParts): string => `${minutes * 60 + seconds}s`;
