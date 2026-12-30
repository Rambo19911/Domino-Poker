"use client";

import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { crystalMoves } from "../crystal/motion";
import type { VisualSeat } from "../mp/gameTableView";
import { tableEffects } from "../tableEffects";
import { GATE_MS, gatesOf, isMissed, nameOf, waitOf, type DueGate } from "./gates";
import type { Comer, Opening } from "./opening";

/** A gate that has begun. */
export interface Gate extends Comer {
  /** When it was due to begin, by this device's clock (`Date.now`). */
  readonly at: number;
  /** Ends as the first turn begins, the page is hidden or the table is left: the gate is to be gone within `GONE_MS`. */
  readonly signal: AbortSignal;
}

export interface Entrances {
  /** The seats whose gate is still to come, and where nobody has been seen yet. */
  readonly awaited: readonly VisualSeat[];
  /** Each from its beginning until its last dust, or until `GONE_MS` after its signal. */
  readonly gates: readonly Gate[];
}

/** How long a gate that is cut short may still be seen. */
export const GONE_MS = 260;

const NOBODY: Entrances = { awaited: [], gates: [] };

/** Not in a hidden tab, not for who wants less motion, and not where the effects of the tables are off. */
const isShown = (): boolean => !document.hidden && crystalMoves() && tableEffects.on();

/** What the gates of one opening have to do with the table they stand at. */
interface Doorway {
  /** Who has been seen at the table stays in sight until their own gate rises. */
  readonly areSeen: boolean;
  /** The gate can be drawn, and its player still sits there. */
  readonly canBegin: (gate: DueGate) => boolean;
  readonly begins: (gate: DueGate & Gate) => void;
  readonly show: Dispatch<SetStateAction<Entrances>>;
}

/** Opens the gates, each at its time. Gives what ends them all at once: the ones that stand, and the ones still to come. */
function openGates(due: readonly DueGate[], { areSeen, canBegin, begins, show }: Doorway): () => void {
  const over = new AbortController();
  const { signal } = over;
  const at = (time: number, run: () => void): void => {
    const timer = setTimeout(run, time - Date.now());
    signal.addEventListener("abort", () => clearTimeout(timer));
  };
  const begin = (gate: DueGate): void => {
    show((last) => ({ ...last, awaited: last.awaited.filter((seat) => seat !== gate.seat) }));
    if (!isShown() || isMissed(gate.at, Date.now()) || !canBegin(gate)) return;
    const opened = { ...gate, signal };
    show((last) => ({ ...last, gates: [...last.gates, opened] }));
    at(Date.now() + GATE_MS, () => show((last) => ({ ...last, gates: last.gates.filter((one) => one !== opened) })));
    begins(opened);
  };
  const end = (): void => {
    over.abort();
    show(({ gates }) => ({ awaited: [], gates }));
  };

  show({ awaited: areSeen ? [] : due.map(({ seat }) => seat), gates: [] });
  for (const gate of due) at(gate.at, () => begin(gate));
  document.addEventListener("visibilitychange", end, { signal });
  signal.addEventListener("abort", tableEffects.subscribe(end));
  return end;
}

/** What the table is at now, and what it says of a gate. */
interface Table {
  readonly opening: Opening | null;
  readonly isReady: () => boolean;
  readonly onGate: (gate: Gate) => void;
}

/** Whoever sits there by now comes in. `latest`: the table as it is each time it is asked. `cameIn`: who has come in already, by table. */
function letIn(latest: () => Table, cameIn: Set<string>, { areSeen, show }: Pick<Doorway, "areSeen" | "show">): (() => void) | undefined {
  const { opening } = latest();
  if (opening === null || !isShown()) return undefined;
  const nameOfComer = (who: string): string => `${opening.table} ${who}`;
  const due = gatesOf({ ...opening, comers: opening.comers.filter(({ who }) => !cameIn.has(nameOfComer(who))) }, Date.now());
  if (due.length === 0) return undefined;
  return openGates(due, {
    areSeen,
    canBegin: ({ who }) => latest().isReady() && latest().opening?.comers.some((one) => one.who === who) === true,
    begins: (gate) => {
      cameIn.add(nameOfComer(gate.who));
      latest().onGate(gate);
    },
    show
  });
}

/**
 * The gates of a table's players: each opens once, as the table does, and the game never waits for one. None for who loads
 * the page again, comes after they have begun or looks away then. `opening`: what the table is at now
 * (`roomOpening` and those beside it), null once its game is on. `isReady`: a gate can be drawn; asked as each is due, and
 * one that can not is left out. `onGate`: told of each gate once, as it begins.
 */
export function useEntrances(opening: Opening | null, isReady: () => boolean, onGate: (gate: Gate) => void): Entrances {
  const [entrances, setEntrances] = useState(NOBODY);
  const latest = useRef<Table>({ opening, isReady, onGate });
  latest.current = { opening, isReady, onGate };
  /** Who has come in, by table. */
  const cameIn = useRef(new Set<string>());

  // Every message brings the table anew: only another countdown is another opening.
  const name = opening && nameOf(opening);
  // Before the table is seen: a player who is awaited is not to be there for one picture.
  useLayoutEffect(() => {
    if (name === null) return undefined;
    const open = (areSeen: boolean) => letIn(() => latest.current, cameIn.current, { areSeen, show: setEntrances });
    const wait = waitOf(latest.current.opening!, Date.now());
    if (wait === 0) return open(false);
    let end: ReturnType<typeof open>;
    const timer = setTimeout(() => (end = open(true)), wait);
    return () => {
      clearTimeout(timer);
      end?.();
    };
  }, [name]);

  const isOver = entrances.gates.some(({ signal }) => signal.aborted);
  useEffect(() => {
    if (!isOver) return undefined;
    const timer = setTimeout(() => setEntrances(NOBODY), GONE_MS);
    return () => clearTimeout(timer);
  }, [isOver]);

  return entrances;
}
