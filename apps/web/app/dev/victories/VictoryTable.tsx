"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { useState } from "react";

import { MpGameTable } from "../../../components/mp/MpGameTable";
import { avatarUrl } from "../../../lib/auth/avatarUrl";
import { finalHonour } from "../../../lib/cup/table/cupVictory";
import { cupTexts } from "../../../lib/cup/texts";
import { getAppStrings, type Locale } from "../../../lib/i18n";
import { initialClientView } from "../../../lib/mp/clientView";
import type { MpGameTableView } from "../../../lib/mp/gameTableView";
import { useAudioSettings } from "../../../lib/useAudioSettings";
import { tableOf } from "../slams/SlamTable";
import styles from "../slams/slams.module.css";

const LAST = { side1: 6, side2: 5 } as const;
const WINNER = 2;
const NO_HINT = { recommendedTileKey: null, recommendedDeclaredNumber: undefined, useHint: async () => undefined, hintsRemaining: 0, hintEnabled: false, hintComputing: false };
const noop = (): void => undefined;

interface Asked {
  readonly locale: Locale;
  readonly name: string;
  readonly isBot: boolean;
  /** The place in a cup's final; null: it is the match of a room. */
  readonly finalPlace: number | null;
  readonly look: PublicLoadout;
}

export function VictoryTable({ locale, name, isBot, finalPlace, look }: Asked) {
  const audio = useAudioSettings();
  const [ended, setEnded] = useState(false);
  const before = tableOf(LAST, { down: ended ? 4 : 3, over: true, answered: false });
  const table: MpGameTableView = {
    ...before,
    phase: ended ? "gameEnd" : "playing",
    currentRound: 7,
    seats: before.seats.map((seat) => (seat.gameSeatIndex === WINNER ? { ...seat, displayId: isBot ? undefined : name, avatar: isBot ? undefined : seat.avatar, isAI: isBot, loadout: look } : seat)),
    ...(ended ? { winnerSeatIndex: WINNER, standingsSeatOrder: [2, 3, 1, 0] } : {}),
    ...(ended && finalPlace !== null ? { victor: { name, avatarSrc: avatarUrl("avatar-03"), loadout: look, honour: finalHonour(finalPlace, cupTexts(locale), locale) } } : {})
  };
  return (
    <>
      <MpGameTable audio={audio} labels={getAppStrings(locale)} table={table} view={{ ...initialClientView, connection: "connected", coinsWon: 120 }} hint={NO_HINT} ownsBot={false} onSubmitBid={noop} onSubmitMove={noop} onExitToLobby={noop} onLeaveFinishedGame={() => setEnded(false)} />
      {/* Away from the corners, where buttons are. */}
      <section className={styles.panel} style={{ inset: "4px auto auto 40%" }} aria-label="Victories">
        <button type="button" onClick={() => setEnded(!ended)}>{ended ? "Before the last tile" : "End the match"}</button>
      </section>
    </>
  );
}
