"use client";

import type { Seat } from "@domino-poker/core/classic";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import type { EyePress } from "../sp/spTable";
import type { JewelState } from "./jewel";
import type { EyeRefusal } from "./refusal";
import type { EyeView } from "./view";

/** The player's own Eye as they use it: the button, then a back; on a phone an avatar between the two. */
export interface EyeUse {
  readonly state: JewelState;
  /** On a phone, whose backs are laid out to be pressed. */
  readonly chosen: Seat | null;
  /** The back that was pressed in this turn, from the press on. */
  readonly touched: EyePress | undefined;
  /** The button: it takes the Eye up, and puts it away again. */
  readonly press: () => void;
  readonly choose: (seat: Seat) => void;
  /** `lightMs`: so long the light is on its way there. */
  readonly touch: (back: EyePress, lightMs: number) => void;
  readonly putAway: () => void;
}

type Armed = { readonly is: "armed"; readonly turn: string; readonly chosen: Seat | null };
type Asked = { readonly is: "asked"; readonly turn: string; readonly touched: EyePress; readonly lightMs: number };
type Use = Armed | Asked;
type SetUse = Dispatch<SetStateAction<Use | null>>;

/** An answer that has not come by then does not come any more. A second press opens no second tile: there is one use in a round, and the game counts it. */
const ANSWER_MS = 5_000;

/**
 * `turn`: the name of the player's own turn, no two alike; undefined while nothing may be pressed: it is not their turn, a
 * trick is still being looked at, or the game cannot hear them. `onOpen` tells the game, and gives false where that could
 * not be done. Undefined is given where the player has no Eye.
 */
export function useEyeUse({ ownEye, turn, refusal, onOpen }: {
  readonly ownEye: EyeView["ownEye"];
  readonly turn: string | undefined;
  readonly refusal: EyeRefusal | undefined;
  readonly onOpen: (press: EyePress) => boolean;
}): EyeUse | undefined {
  const { armed, asked, setUse } = useUse(turn, refusal);
  useAsking(asked, onOpen, setUse);

  if (ownEye === undefined) return undefined;
  const state = stateOf(ownEye, turn, armed, asked);
  return {
    state,
    chosen: armed && armed.chosen,
    touched: asked?.touched,
    press: () => setUse(state === "may" ? { is: "armed", turn: turn!, chosen: null } : asked),
    choose: (seat) => armed && setUse({ ...armed, chosen: seat }),
    touch: (touched, lightMs) => armed && setUse({ is: "asked", turn: armed.turn, touched, lightMs }),
    putAway: () => setUse(asked)
  };
}

/** What is over with its turn, or with a refusal. */
function useUse(turn: string | undefined, refusal: EyeRefusal | undefined): { readonly armed: Armed | null; readonly asked: Asked | null; readonly setUse: SetUse } {
  const [use, setUse] = useState<Use | null>(null);
  const [heard, setHeard] = useState(refusal);
  // While the table is drawn, not after it: a turn that is over has nothing to press in it for one picture.
  const isOver = use !== null && use.turn !== turn;
  const isRefused = refusal !== heard;
  if (isRefused) setHeard(refusal);
  if (isOver || isRefused) setUse(null);
  return { armed: use?.is === "armed" ? use : null, asked: use?.is === "asked" ? use : null, setUse };
}

/** Tells the game once the light is there. What it did not take, and what it does not answer, is let go of. */
function useAsking(asked: Asked | null, onOpen: (press: EyePress) => boolean, setUse: SetUse): void {
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    if (asked === null) return undefined;
    const letGo = (): void => setUse((latest) => (latest === asked ? null : latest));
    let timer = setTimeout(() => {
      if (open.current(asked.touched)) timer = setTimeout(letGo, ANSWER_MS);
      else letGo();
    }, asked.lightMs);
    return () => clearTimeout(timer);
  }, [asked, setUse]);
}

function stateOf(ownEye: NonNullable<EyeView["ownEye"]>, turn: string | undefined, armed: Armed | null, asked: Asked | null): JewelState {
  if (ownEye === "spent" || asked !== null) return "spent";
  if (ownEye !== "ready" || turn === undefined) return "wait";
  return armed === null ? "may" : "armed";
}
