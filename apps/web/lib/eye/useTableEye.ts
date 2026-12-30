"use client";

import { useMemo, useState } from "react";

import { useTurnErrorToast } from "../mp/useTurnErrorToast";
import type { EyePress } from "../sp/spTable";
import { eyeHands, type EyeHand, type OtherPlayer } from "./hands";
import { refusalWords, type EyeRefusal } from "./refusal";
import { useEyeUse, type EyeUse } from "./useEyeUse";
import { useShownEye, type ShownEye } from "./useShownEye";

/** Crystal Eye at one table: what is seen of it, and the player's own use of it. */
export interface TableEye {
  readonly shown: ShownEye;
  /** Undefined for who has none, and for who only watches. */
  readonly use: EyeUse | undefined;
  readonly hands: readonly EyeHand[];
  /** Why the last press opened nothing, for as long as that is told. */
  readonly problem: string | null;
}

export function useTableEye({ others, turn, refusal, onOpen, ...view }: Omit<Parameters<typeof useShownEye>[0], "touched"> & {
  readonly others: readonly OtherPlayer[];
  readonly turn: string | undefined;
  readonly refusal?: EyeRefusal | undefined;
  readonly onOpen: (press: EyePress) => boolean;
}): TableEye {
  const use = useEyeUse({ ownEye: view.eye?.ownEye, turn, refusal, onOpen });
  const shown = useShownEye({ ...view, touched: use?.touched });
  const { say } = shown;
  // What was refused at the table before this one is no news here.
  const [old] = useState(refusal);
  const told = useMemo(() => {
    const message = refusal && refusal !== old && say && refusalWords(say, refusal);
    return message ? { code: refusal.code, message } : undefined;
  }, [refusal, old, say]);
  return {
    shown,
    use,
    hands: use === undefined ? [] : eyeHands(others, { revealed: view.revealed, eye: view.eye, shown: view.shown, eyed: shown.eyed }),
    problem: useTurnErrorToast(told)
  };
}
