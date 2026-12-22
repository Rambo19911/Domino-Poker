"use client";

import { createContext, useCallback, useState } from "react";

import type { TableMoment } from "../audio/tableMoment";
import type { SlamCue, TablePlay } from "./player";
import { tableEvents } from "./tableEvents";

/** The newest tile of the table around has hit it: what it brought about may be told. */
export const TileDown = createContext(true);

/**
 * Whether every tile played has hit the table. The game does not wait for a slammed
 * one, and what it brings about may come in while it is still in the air: a window
 * that tells of it opens once this says so. `moment` and `play` are those the table's
 * `SlamEffect` has; the `onCue` given back goes to it, and passes every cue on.
 */
export function useLanding(moment: TableMoment | null, play: TablePlay | null, onCue: (cue: SlamCue) => void): { readonly down: boolean; readonly onCue: (cue: SlamCue) => void } {
  const [seen, setSeen] = useState({ moment, inAir: 0 });
  let now = seen;
  // While the table is drawn, not after it: a window must not be seen for one picture.
  if (moment !== null && !isSame(seen.moment, moment)) {
    const played = play !== null && tableEvents(seen.moment, moment).includes("play");
    now = { moment, inAir: seen.inAir + (played ? 1 : 0) };
    setSeen(now);
  }
  const hear = useCallback(
    (cue: SlamCue): void => {
      if (cue.cue === "landed") setSeen((last) => ({ ...last, inAir: Math.max(0, last.inAir - 1) }));
      onCue(cue);
    },
    [onCue]
  );
  return { down: now.inAir === 0, onCue: hear };
}

const isSame = (before: TableMoment | null, after: TableMoment): boolean =>
  before !== null && (Object.keys(after) as (keyof TableMoment)[]).every((key) => before[key] === after[key]);
