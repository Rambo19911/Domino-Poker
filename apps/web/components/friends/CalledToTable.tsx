"use client";

import { useState, type ReactNode } from "react";

import { callPlace, useIsInMatch, type WhereCalled } from "../../lib/friends/callPlace";
import { useFriendWords } from "../../lib/friends/useFriendWords";
import type { AppStrings, Locale } from "../../lib/i18n";
import { useLiveConnection } from "../../lib/live/LiveConnection";
import { useIsPhonePortrait } from "../../lib/mobileStage";
import type { Table } from "../../lib/shell/useInviteLink";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { ExitDialog } from "../GameDialogs";
import { Presence } from "../usePresence";
import { CallNotice } from "./CallNotice";

export interface CalledToTableProps extends Pick<WhereCalled, "screen" | "canAsk"> {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** The player is at a game alone that is lost to who leaves it: they are asked first. */
  readonly isGameLost: boolean;
  /** What is lost beside that game. */
  readonly warning: string | undefined;
  /** Away from the screen, and to the table. */
  readonly onGo: (table: Table) => void;
  /** The screen. */
  readonly children: ReactNode;
}

/** A friend's call over whatever screen the player is at, and the way from there to the friend's table. */
export function CalledToTable({ audio, labels, locale, screen, canAsk, isGameLost, warning, onGo, children }: CalledToTableProps) {
  /** The table for which the player would give their game up. */
  const [wanted, setWanted] = useState<Table | null>(null);
  const isInMatch = useIsInMatch(useLiveConnection());
  const isPhone = useIsPhonePortrait();
  const question = useFriendWords(wanted !== null, locale)?.("leaveForTable");
  const go = (table: Table): void => {
    setWanted(null);
    onGo(table);
  };
  return (
    <>
      <CallNotice locale={locale} playClick={() => audio.play("uiClick")} place={callPlace({ screen, canAsk, isInMatch, isPhone })} onTake={isGameLost ? setWanted : go} />
      {children}
      <Presence open={wanted !== null && question !== undefined}>
        {wanted && question && <ExitDialog audio={audio} labels={labels} question={question} warning={warning} onCancel={() => setWanted(null)} onExit={() => go(wanted)} />}
      </Presence>
    </>
  );
}
