"use client";

import type { cup } from "@domino-poker/shared";
import { useMemo } from "react";

import { aroundCup } from "../../lib/around/around";
import { useStill } from "../../lib/around/useStill";
import type { LiveState } from "../../lib/cup/live/liveState";
import type { CupTexts } from "../../lib/cup/texts";
import type { Locale } from "../../lib/i18n";
import { AroundPanel } from "./AroundPanel";

export interface AroundCupProps {
  /** What the page holds of the cup's topics; null: nothing yet. */
  readonly live: LiveState | null;
  readonly at: Pick<cup.TableKey, "cupId" | "stage">;
  readonly round: number;
  readonly rounds: number;
  /** The player has to find a tile, or to bid. */
  readonly isTurn: boolean;
  readonly locale: Locale;
  readonly t: CupTexts;
}

const SAID = {
  play: { shade: "full", word: "tbFilterLive" },
  done: { shade: "half", word: "tbFilterDone" },
  wait: { shade: "empty", word: "arWaiting" }
} as const satisfies Record<cup.TableState, object>;

/** Around a table of the cup: the round, the other tables of its stage, and who plays best in the whole cup. */
export function AroundCup({ live, at: { cupId, stage }, round, rounds, isTurn, locale, t }: AroundCupProps) {
  const around = useStill(useMemo(() => live && aroundCup(live, { cupId, stage }), [live, cupId, stage]), isTurn);
  const counts = around?.counts ?? null;
  return (
    <AroundPanel
      locale={locale}
      round={round}
      rounds={rounds}
      roundWords={t("ttRoundOf", { round, rounds })}
      counts={counts && { title: t("tabTables"), parts: counts.map(({ is, count }) => ({ sign: is, shade: SAID[is].shade, count, word: t(SAID[is].word) })) }}
      best={{ title: t("arBest"), people: around?.best ?? [] }}
    />
  );
}
