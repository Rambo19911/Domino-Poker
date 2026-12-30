import type { GameState } from "@domino-poker/core";
import { useCallback, useMemo, useState } from "react";

import { openEye, spEye, stepSpTable, type EyePress, type SpEye, type SpTable } from "./spTable";

export interface SpTableInPlay {
  readonly table: SpTable;
  /** Another game takes the place of this one. */
  readonly setTable: (table: SpTable) => void;
  /** The game goes on, from whatever it is by then. */
  readonly setGameState: (next: (latest: GameState) => GameState) => void;
  /** What the table shows of Crystal Eye. */
  readonly eye: SpEye;
  /** The player presses a back. Where the rule refuses it nothing happens: `eye` stays the same object. */
  readonly openEye: (press: EyePress) => void;
}

/** The table of a game against the computer, begun by `first`. */
export function useSpTable(first: () => SpTable): SpTableInPlay {
  const [table, setTable] = useState(first);
  const setGameState = useCallback<SpTableInPlay["setGameState"]>((next) => setTable((latest) => stepSpTable(latest, next(latest.game))), []);
  const press = useCallback((pressed: EyePress) => setTable((latest) => openEye(latest, pressed)), []);
  const eye = useMemo(() => spEye(table), [table]);
  return { table, setTable, setGameState, eye, openEye: press };
}
