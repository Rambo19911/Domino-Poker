"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";

import type { SlamCue } from "../../../lib/slam/player";

export const EFFECTS = {
  "Plain knock": null,
  "Emerald Wave": "slam.emerald-wave",
  "Golden Sparks": "slam.gold-sparks",
  Lightning: "slam.lightning",
  "Frost Shatter": "slam.frost",
  "Phoenix Flame": "slam.phoenix",
  "Nebula Portal": "slam.nebula"
} as const;
export type Effect = keyof typeof EFFECTS;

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
