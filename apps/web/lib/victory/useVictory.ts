"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { TableMoment } from "../audio/tableMoment";
import { effectsAllowed } from "../effects/motion";
import { HOLD_AT_MOST_MS } from "../slam/conductor";
import type { SlamCue, TablePlay } from "../slam/player";
import { tableEvents } from "../slam/tableEvents";
import { tableEffects } from "../tableEffects";
import { useWornCrest } from "../teams/useWornCrest";
import { victoryFx } from "./effects";
import { fxOf, readyFx, type VictoryWinner } from "./winner";

/** The match's last tile, its slam and its trick are looked at for this long before the winner is shown: the sound of the trick has died away then. */
const LAST_TILE_MS = 1_050;
/** The winner is due sooner than this at the slowest slam. After it the result comes without the winner, whatever has become of the cue. */
const AWAITED_AT_MOST_MS = HOLD_AT_MOST_MS + LAST_TILE_MS + 500;

/** `awaited`: the match is over, and its winner will be told of in a moment. */
type Stage = "none" | "awaited" | "shown";

interface Seen {
  readonly moment: TableMoment | null;
  readonly stage: Stage;
}

export interface Victory {
  readonly stage: Stage;
  /** The winner has been seen, or need not be. */
  readonly end: () => void;
  /** The `onCue` for the table: it passes every cue on, the winner's as the winner is shown. */
  readonly onCue: (cue: SlamCue) => void;
}

/** The newest tile of a table that shows the winner. */
export const winnerFirst = (play: TablePlay | null): TablePlay | null => play && { ...play, winnerFirst: true };

/**
 * When a table shows the winner of its match: once, as the match ends before the
 * viewer's eyes. Not to who loads the page again, was away or lost the link, and not where the
 * effects are off: they have the result at once. `moment`: what the table shows; null: this table shows no winner.
 * `worn`: what its players wear, so that the pictures are there in time. `winner`: whom the table then shows; the table's own
 * sound is not heard over a victory that has another.
 */
export function useVictory(moment: TableMoment | null, worn: readonly (string | undefined)[], winner: VictoryWinner | null, onCue: (cue: SlamCue) => void): Victory {
  const [seen, setSeen] = useState<Seen>({ moment, stage: "none" });
  // While the table is drawn, not after it: the result must not be seen for one picture.
  const now = moment === null ? seen : after(seen, moment);
  if (now !== seen) setSeen(now);
  const isOff = moment === null;

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const landedAt = useRef(-Infinity);
  const latest = useRef(winner);
  latest.current = winner;
  useEffect(() => () => clearTimeout(timer.current), []);

  const wanted = [...new Set(worn)].join();
  useEffect(() => {
    if (tableEffects.on()) for (const item of wanted.split(",")) void victoryFx(item).load?.();
  }, [wanted]);
  useCrestOf(winner);

  const turnTo = useCallback((stage: Stage) => setSeen((last) => ({ ...last, stage: last.stage === "none" ? "none" : stage })), []);
  const end = useCallback(() => turnTo("none"), [turnTo]);
  const isAwaited = now.stage === "awaited";
  useEffect(() => {
    if (!isAwaited) return undefined;
    const deadline = setTimeout(end, AWAITED_AT_MOST_MS);
    return () => {
      clearTimeout(deadline);
      // A new match has no word of the winner of the one before.
      clearTimeout(timer.current);
    };
  }, [isAwaited, end]);
  const hear = useCallback(
    (cue: SlamCue): void => {
      if (cue.cue === "landed") landedAt.current = performance.now();
      if (cue.cue !== "win" || isOff) return onCue(cue);
      const tell = (): void => {
        const isSeen = cue.heard && !document.hidden;
        const isShown = isSeen && tableEffects.on();
        onCue({ ...cue, heard: isSeen, own: soundsItself(latest.current) });
        turnTo(isShown ? "shown" : "none");
      };
      const wait = cue.heard && tableEffects.on() ? landedAt.current + LAST_TILE_MS - performance.now() : 0;
      clearTimeout(timer.current);
      if (wait > 0) timer.current = setTimeout(tell, wait);
      else tell();
    },
    [isOff, onCue, turnTo]
  );
  return { stage: now.stage, end, onCue: hear };
}

/** Gets the crest that the winner's effect shows. No other at a table is as large, so it is asked for only now: the winner is known as the match ends, some seconds before their crest is seen. */
function useCrestOf(winner: VictoryWinner | null): void {
  const crest = useWornCrest(winner?.loadout)?.code;
  const fx = winner && fxOf(winner);
  useEffect(() => {
    if (crest !== undefined && fx !== null && "crest" in fx && tableEffects.on()) void fx.crest(crest);
  }, [crest, fx]);
}

/** Not where no victory is shown, and the still picture, for who wants less motion, has no sound. */
const soundsItself = (winner: VictoryWinner | null): boolean => winner !== null && tableEffects.on() && effectsAllowed() && readyFx(fxOf(winner)).sounds !== undefined;

/** What is seen once the table shows `moment`; the same thing when that is known. */
function after(seen: Seen, moment: TableMoment): Seen {
  const stage = moment.over !== "match" ? "none" : tableEvents(seen.moment, moment).includes("win") ? "awaited" : seen.stage;
  const isSame = seen.moment !== null && (Object.keys(moment) as (keyof TableMoment)[]).every((key) => seen.moment?.[key] === moment[key]);
  return isSame && stage === seen.stage ? seen : { moment, stage };
}
