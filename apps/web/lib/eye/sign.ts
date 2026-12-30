import { moveLids, SHUT, sightOf, easeOut, type LidStep } from "./lids";
import type { Timed } from "./moment";
import { box, boxAt, eyePiece, type Point, type SignKind } from "./pieces";

/** How large the eye of the sign is, in pixels of the table: its picture was drawn at so many of them. */
export const SIGN_SIZE: Readonly<Record<SignKind, number>> = { back: 70 / 2.3, open: 44 / 2.3 };
const OPENS = { back: 0.42, open: 0.54 } as const;

/** The sign as something that opens and shuts, in the place of the still picture of it. */
export interface MovingSign {
  readonly node: HTMLElement;
  readonly moves: (timed: Timed, way: readonly LidStep[]) => void;
  readonly flash: HTMLElement;
}

export function movingSign(on: SignKind, at: Point): MovingSign {
  const open = document.createElement("i");
  open.className = "eyeSignOpen";
  open.dataset.on = on;
  const sight = sightOf(SIGN_SIZE[on], [open], OPENS[on]);
  const flash = box("eyeSignFlash");
  return { node: boxAt(at, "eyeSignMoves", eyePiece(`shut-${on}`), sight.node, flash), moves: (timed, way) => moveLids(timed, sight, way), flash };
}

/** It appears as the eye of light has come to its place; where that has shut on its way, it opens then. */
export function signComes(timed: Timed, { node, moves }: MovingSign, over: number, isOpen: boolean): void {
  timed(node, [{ at: 0, opacity: 0 }, { at: over - 50, opacity: 0 }, { at: over + 20, opacity: 1 }]);
  if (!isOpen) moves(timed, [[0, SHUT], [over - 20, SHUT], [over + 110, 1, easeOut]]);
}

/** Its tile is played: the lids close, a line of light runs along them, and it is gone. */
export function signGoes(timed: Timed, { node, moves, flash }: MovingSign): void {
  moves(timed, [[0, 1], [150, SHUT]]);
  timed(flash, [
    { at: 0, transform: "scale(.2, .5)", opacity: 0 },
    { at: 120, transform: "scale(.7, .8)", opacity: 0.5 },
    { at: 175, transform: "scale(1.5, 1)", opacity: 1 },
    { at: 420, transform: "scale(2.6, .15)", opacity: 0 }
  ]);
  timed(node, [{ at: 0, opacity: 1, scale: 1 }, { at: 200, opacity: 1, scale: 1 }, { at: 420, opacity: 0, scale: 0.7 }]);
}
