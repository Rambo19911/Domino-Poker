import { useEffect, useRef } from "react";

import type { EffectName } from "../audio/effectFiles";
import { soundEffects } from "../audio/soundEffects";
import { view, type Happening, type TableState } from "./table";

const SOUND_OF: Readonly<Record<Happening["kind"], EffectName>> = {
  pair: "trickComplete",
  park: "tilePlaced",
  alone: "pyramidAlone",
  undo: "pyramidUndo",
  stuck: "pyramidStuck",
  cleared: "matchWin"
};

/** What lies between two states of the table: a new game, one that goes on where it was left, or the next action of the same. */
export function stepBetween(before: TableState | null, now: TableState): "deal" | "open" | "action" {
  const isUntouched = ({ moves, undos }: TableState): boolean => moves.length === 0 && undos === 0;
  // An undo is counted: a table is untouched again only in a new game, of the same tiles too.
  if (before !== null && before.deal === now.deal && (isUntouched(before) || !isUntouched(now))) {
    return "action";
  }
  return isUntouched(now) ? "deal" : "open";
}

function soundsOf(before: TableState | null, now: TableState): readonly EffectName[] {
  const step = stepBetween(before, now);
  if (step !== "action") {
    return step === "deal" ? ["deal"] : [];
  }
  if (now.picked !== null && now.picked !== before?.picked) {
    return ["pyramidPick"];
  }
  return now.last === before?.last ? [] : view(now).happened.map(({ kind }) => SOUND_OF[kind]);
}

/** The sounds of the pyramid's table, each as the player does what it tells of. */
export function useTableSounds(state: TableState): void {
  const heard = useRef<TableState | null>(null);

  useEffect(() => {
    soundEffects.loadPlace("pyramid");
    return soundEffects.openTable();
  }, []);

  useEffect(() => {
    const before = heard.current;
    heard.current = state;
    if (before !== state) {
      soundsOf(before, state).forEach((sound) => soundEffects.play(sound));
    }
  }, [state]);
}
