"use client";

import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { effectsAllowed } from "../effects/motion";
import type { VisualSeat } from "../mp/gameTableView";
import { tableEffects } from "../tableEffects";
import { GATE_MS, gatesOf, isMissed, nameOf, type DueGate } from "./gates";
import type { Opening } from "./opening";

/** A gate that has begun. */
export interface Gate {
  /** As the table is drawn: 0 at the bottom, then on round it. */
  readonly seat: VisualSeat;
  /** The viewer's own. */
  readonly isOwn: boolean;
  /** When it was due to begin, by this device's clock (`Date.now`). */
  readonly at: number;
  /** Ends as the first turn begins, the page is hidden or the table is left: the gate is to be gone within `GONE_MS`. */
  readonly signal: AbortSignal;
}

export interface Entrances {
  /** The seats whose gate is still to come. */
  readonly awaited: readonly VisualSeat[];
  /** Each from its beginning until its last dust, or until `GONE_MS` after its signal. */
  readonly gates: readonly Gate[];
}

/** How long a gate that is cut short may still be seen. */
export const GONE_MS = 260;

const NOBODY: Entrances = { awaited: [], gates: [] };

/** Not in a hidden tab, not for who wants less motion, and not where the effects of the tables are off. */
const isShown = (): boolean => !document.hidden && effectsAllowed() && tableEffects.on();

/** What the gates of one opening have to do with the table they stand at. */
interface Doorway {
  readonly isStillThere: (gate: DueGate) => boolean;
  readonly begins: (gate: DueGate & Gate) => void;
  readonly show: Dispatch<SetStateAction<Entrances>>;
}

/** Opens the gates, each at its time. Gives what ends them all at once: the ones that stand, and the ones still to come. */
function openGates(due: readonly DueGate[], { isStillThere, begins, show }: Doorway): () => void {
  const over = new AbortController();
  const { signal } = over;
  const at = (time: number, run: () => void): void => {
    const timer = setTimeout(run, time - Date.now());
    signal.addEventListener("abort", () => clearTimeout(timer));
  };
  const begin = (gate: DueGate): void => {
    show((last) => ({ ...last, awaited: last.awaited.filter((seat) => seat !== gate.seat) }));
    if (!isShown() || isMissed(gate.at, Date.now()) || !isStillThere(gate)) return;
    const opened = { ...gate, signal };
    show((last) => ({ ...last, gates: [...last.gates, opened] }));
    at(Date.now() + GATE_MS, () => show((last) => ({ ...last, gates: last.gates.filter((one) => one !== opened) })));
    begins(opened);
  };
  const end = (): void => {
    over.abort();
    show(({ gates }) => ({ awaited: [], gates }));
  };

  show({ awaited: due.map(({ seat }) => seat), gates: [] });
  for (const gate of due) at(gate.at, () => begin(gate));
  document.addEventListener("visibilitychange", end, { signal });
  signal.addEventListener("abort", tableEffects.subscribe(end));
  return end;
}

/**
 * The gates of a table's players: each opens once, as the table does, and the game never waits for one. None for who loads
 * the page again, comes in the middle of the countdown or looks away as it begins. `opening`: what the table is at now
 * (`roomOpening` and those beside it), null once its game is on. `onGate`: told of each gate once, as it begins.
 */
export function useEntrances(opening: Opening | null, onGate: (gate: Gate) => void): Entrances {
  const [entrances, setEntrances] = useState(NOBODY);
  const latest = useRef({ opening, onGate });
  latest.current = { opening, onGate };
  /** Who has come in, by table. */
  const cameIn = useRef(new Set<string>());

  // Every message brings the table anew: only another countdown is another opening.
  const name = opening && nameOf(opening);
  // Before the table is seen: a player who is awaited is not to be there for one picture.
  useLayoutEffect(() => {
    const opens = latest.current.opening;
    if (name === null || opens === null || !isShown()) return undefined;
    const { table, comers } = opens;
    const due = gatesOf({ ...opens, comers: comers.filter(({ who }) => !cameIn.current.has(`${table} ${who}`)) }, Date.now());
    if (due.length === 0) return undefined;
    return openGates(due, {
      isStillThere: ({ who }) => latest.current.opening?.comers.some((one) => one.who === who) === true,
      begins: (gate) => {
        cameIn.current.add(`${table} ${gate.who}`);
        latest.current.onGate(gate);
      },
      show: setEntrances
    });
  }, [name]);

  const isOver = entrances.gates.some(({ signal }) => signal.aborted);
  useEffect(() => {
    if (!isOver) return undefined;
    const timer = setTimeout(() => setEntrances(NOBODY), GONE_MS);
    return () => clearTimeout(timer);
  }, [isOver]);

  return entrances;
}
