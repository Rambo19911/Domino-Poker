import type { GameState } from "@domino-poker/core";
import { useCallback, useMemo, useState } from "react";

import { named, openEye, spEye, stepSpTable, type EyePress, type SeatNames, type SpEye, type SpTable } from "./spTable";

export interface SpTableInPlay {
  readonly table: SpTable;
  /** The game goes on, from whatever it is by then. */
  readonly setGameState: (next: (latest: GameState) => GameState) => void;
  /** What the table shows of Crystal Eye. */
  readonly eye: SpEye;
  /** The player presses a back. Where the rule refuses it nothing happens: `eye` stays the same object. */
  readonly openEye: (press: EyePress) => void;
}

/** The table of a game against the computer, begun by `first`: one game, whatever is learnt meanwhile of who plays it. `names` may change at any time, and are the same object while they do not. */
export function useSpTable(first: () => SpTable, names: SeatNames): SpTableInPlay {
  const [dealt, setTable] = useState(first);
  const game = useMemo(() => named(dealt.game, names), [dealt.game, names]);
  const table = useMemo(() => ({ ...dealt, game }), [dealt, game]);
  const setGameState = useCallback<SpTableInPlay["setGameState"]>((next) => setTable((latest) => stepSpTable(latest, next(latest.game))), []);
  const press = useCallback((pressed: EyePress) => setTable((latest) => openEye(latest, pressed)), []);
  const eye = useMemo(() => spEye(dealt), [dealt]);
  return { table, setGameState, eye, openEye: press };
}
