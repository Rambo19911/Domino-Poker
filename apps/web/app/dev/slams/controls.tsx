"use client";

import type { DominoTile, RevealedTile } from "@domino-poker/core";
import { useCallback, useEffect, useRef, type RefObject } from "react";

import type { SlamCue } from "../../../lib/slam/player";
import type { ShownLightning } from "../../../lib/slam/useLanding";

export const EFFECTS = {
  "Plain knock": null,
  "Emerald Wave": "slam.emerald-wave",
  "Golden Sparks": "slam.gold-sparks",
  Lightning: "slam.lightning",
  "Frost Shatter": "slam.frost",
  "Phoenix Flame": "slam.phoenix",
  "Nebula Portal": "slam.nebula",
  "Crystal Slam": "reward.slam.crystal"
} as const;
export type Effect = keyof typeof EFFECTS;

/** Whose tile the slammed one turns up, by the seat. */
export const TURNS_UP = { Nobody: null, Left: 1, Top: 2, Right: 3, "Own hand": 0 } as const;
export type TurnsUp = keyof typeof TURNS_UP;
/** The tiles of the same player that were open before. */
export const OPEN_BEFORE = { None: 0, One: 1, Two: 2 } as const;
export type OpenBefore = keyof typeof OPEN_BEFORE;
const OPENED: readonly DominoTile[] = [{ side1: 3, side2: 3 }, { side1: 4, side2: 0 }, { side1: 6, side2: 4 }];

/** What Lightning has turned up by now, and the tile it will strike with. `own`: the one of the player's hand that it turns up there. */
export function lightningOf({ turnsUp, before, own, charged, hasStruck }: { readonly turnsUp: TurnsUp; readonly before: OpenBefore; readonly own: DominoTile; readonly charged: DominoTile; readonly hasStruck: boolean }): ShownLightning {
  const seat = TURNS_UP[turnsUp];
  if (seat === null) return { revealed: [] };
  const open = OPENED.slice(0, OPEN_BEFORE[before]).map((tile): RevealedTile => ({ seat, tile }));
  return hasStruck ? { revealed: [...open, { seat, tile: seat === 0 ? own : OPENED[2]! }] } : { revealed: open, charged };
}

/** How long a bot thinks before it answers a tile (`BOT_PAUSE_MS`). */
export const ANSWER_MS = 800;

/** Plays steps on a table one after another, and writes down when each cue of theirs came. */
export function useSteps(): { readonly cues: RefObject<HTMLOutputElement | null>; readonly onCue: (cue: SlamCue) => void; readonly run: (steps: readonly (() => void)[], gap: number) => void } {
  /** Written straight onto the page: drawing the table again as a tile strikes would be measured with the effect. */
  const cues = useRef<HTMLOutputElement | null>(null);
  const startedAt = useRef(0);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  /** The first step comes once the table is seen as it was before it. */
  const run = (steps: readonly (() => void)[], gap: number): void => {
    timers.current.forEach(window.clearTimeout);
    if (cues.current) cues.current.textContent = "";
    timers.current = steps.map((step, at) =>
      window.setTimeout(() => {
        if (at === 0) startedAt.current = performance.now();
        step();
      }, 100 + at * gap)
    );
  };

  const onCue = useCallback(({ cue, heard }: SlamCue): void => {
    const at = Math.round(performance.now() - startedAt.current);
    if (cues.current) cues.current.textContent += `${cues.current.textContent ? ", " : ""}${cue}${heard ? "" : " (silent)"} ${at} ms`;
  }, []);

  return { cues, onCue, run };
}

export function Choice<Name extends string>({ name, of, chosen, onChoose }: { readonly name: string; readonly of: Readonly<Record<Name, unknown>>; readonly chosen: Name; readonly onChoose: (name: Name) => void }) {
  return (
    <label>
      {name}
      <select value={chosen} onChange={(event) => onChoose(event.target.value as Name)}>
        {Object.keys(of).map((each) => (
          <option key={each}>{each}</option>
        ))}
      </select>
    </label>
  );
}
