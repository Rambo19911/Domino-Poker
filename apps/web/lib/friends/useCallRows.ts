"use client";

import { useState } from "react";

import type { Call } from "../social/socialState";
import { useCalls, type Calls } from "../social/useSocial";
import { useSteady } from "./useSteadyOrder";

/** A call that stands over the friends. `is`: what has become of it since it was drawn there. */
export interface CallRow {
  readonly call: Call;
  readonly is: "open" | "over" | "away";
}

/**
 * The friends who call, the last on top. Nobody comes and no row closes up while the hand `isBusy` in the list, for what
 * is under it would be another one; the notice over the screen has told of the call by then.
 */
export function useCallRows(isBusy: boolean): Pick<Calls, "note" | "putAway"> & { readonly rows: readonly CallRow[] } {
  const { calls, note, putAway } = useCalls();
  const [away, setAway] = useState<ReadonlySet<string>>(new Set());
  const shown = useSteady(calls, isBusy);
  const open = new Set(calls.map(nameOf));
  const rows = shown.map((call): CallRow => ({ call, is: open.has(nameOf(call)) ? "open" : away.has(nameOf(call)) ? "away" : "over" })).reverse();
  return {
    rows,
    note,
    putAway: (call) => {
      setAway((before) => new Set(before).add(nameOf(call)));
      putAway(call);
    }
  };
}

const nameOf = ({ player, code }: Call): string => `${player.u} ${code}`;
