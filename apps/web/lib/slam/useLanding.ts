"use client";

import type { DominoTile, RevealedTile } from "@domino-poker/core";
import { createContext, useCallback, useState } from "react";

import type { TableMoment } from "../audio/tableMoment";
import type { SlamCue, TablePlay } from "./player";
import { has, isSameLightning, NO_LIGHTNING, strikeBetween, struckPlay, type LightningFrame, type Strike } from "./strike";
import { tableEvents } from "./tableEvents";

/** The newest tile of the table around has hit it: what it brought about may be told. */
export const TileDown = createContext(true);

/** What of Lightning a table draws: the open tiles, and a mark on the viewer's own charged one. */
export type ShownLightning = Pick<LightningFrame, "revealed" | "charged">;

export const openTilesOf = ({ revealed }: ShownLightning, seat: number): readonly DominoTile[] => revealed.filter((one) => one.seat === seat).map(({ tile }) => tile);

interface Seen {
  readonly moment: TableMoment | null;
  readonly lightning: LightningFrame;
  /** What the newest tile did as Lightning. */
  readonly strike: Strike | null;
  /** The tiles that have not hit the table yet, the first played first: what each of them turns up. */
  readonly air: readonly (RevealedTile | null)[];
}

export interface Landing {
  /** Every tile played has hit the table. */
  readonly down: boolean;
  readonly play: TablePlay | null;
  readonly lightning: ShownLightning;
  readonly onCue: (cue: SlamCue) => void;
}

/**
 * What a table may show by now. The game does not wait for a slammed tile, and what
 * it brings about may come in while it is still in the air: a window that tells of it
 * opens once this says `down`, and a tile that it turns up is face down until then.
 * `moment` and `lightning` are what the table shows. The `play` and the `onCue` given
 * back go to the table's `SlamEffect`; it passes every cue on.
 */
export function useLanding(moment: TableMoment | null, play: TablePlay | null, onCue: (cue: SlamCue) => void, lightning: LightningFrame = NO_LIGHTNING): Landing {
  const [seen, setSeen] = useState<Seen>({ moment, lightning, strike: null, air: [] });
  // While the table is drawn, not after it: a window must not be seen for one picture.
  const now = moment === null ? seen : after(seen, moment, lightning, play !== null);
  if (now !== seen) setSeen(now);
  const hear = useCallback(
    (cue: SlamCue): void => {
      if (cue.cue === "landed") setSeen((last) => ({ ...last, air: last.air.slice(1) }));
      onCue(cue);
    },
    [onCue]
  );
  return {
    down: now.air.length === 0,
    play: play !== null && now.strike !== null ? struckPlay(play, now.strike) : play,
    lightning: { revealed: lightning.revealed.filter((one) => !has(now.air, one)), charged: lightning.charged },
    onCue: hear
  };
}

/** What is seen once the table shows `moment`; the same thing when that is known. */
function after(seen: Seen, moment: TableMoment, lightning: LightningFrame, hasPlay: boolean): Seen {
  if (isSame(seen.moment, moment) && isSameLightning(seen.lightning, lightning)) return seen;
  if (!hasPlay || !tableEvents(seen.moment, moment).includes("play")) return { ...seen, moment, lightning, strike: null };
  const strike = seen.moment && strikeBetween({ ...seen.moment, lightning: seen.lightning }, { ...moment, lightning });
  return { moment, lightning, strike, air: [...seen.air, strike?.hit ?? null] };
}

const isSame = (before: TableMoment | null, after: TableMoment): boolean =>
  before !== null && (Object.keys(after) as (keyof TableMoment)[]).every((key) => before[key] === after[key]);
