import type { DominoTile } from "@domino-poker/core";
import type { Position, PyramidPosition } from "@domino-poker/core/pyramid";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import type { Rect } from "../../lib/classic/tableLayout";
import { lessMotion } from "../../lib/effects/motion";
import { view, type TableState } from "../../lib/pyramid/table";
import type { PyramidPlaces } from "../../lib/pyramid/tableLayout";
import { stepBetween } from "../../lib/pyramid/useTableSounds";

/* The state is always ahead of the picture: a touch meets the table as it is, whatever still moves on it. */

/** A tile that has left the game and is still seen going. */
export interface GoneTile {
  readonly at: Position;
  readonly tile: DominoTile;
  readonly place: Rect;
  /** How far it goes. */
  readonly to: Shift;
}

interface Shift {
  readonly x: number;
  readonly y: number;
}

interface Movement {
  readonly frames: Keyframe[];
  readonly options: KeyframeAnimationOptions;
}

/** Where a tile lies, and whether it can be taken there. */
export interface TilePlace {
  readonly at: "free" | "pocket" | "covered";
  readonly place: Rect;
}

type Last = TableState["last"];

const STANDARD = "cubic-bezier(0.2, 0, 0, 1)";
const EXIT = "cubic-bezier(0.4, 0, 1, 1)";

/** How long what the last action did is shown, in ms: what was made, or what lies on the covered tile. */
const NEWS_MS: Partial<Record<NonNullable<Last>["kind"], number>> = { pair: 650, alone: 650, covered: 550 };

/** Where a tile lies now; `null` once it is gone. */
export function whereIs({ free, left, slots }: PyramidPosition, at: Position, places: PyramidPlaces): TilePlace | null {
  const slot = slots.indexOf(at);
  if (slot >= 0) {
    return { at: "pocket", place: places.pockets[slot]! };
  }
  return left.includes(at) ? { at: free.includes(at) ? "free" : "covered", place: places.tiles[at]! } : null;
}

const shiftText = ({ x, y }: Shift): string => `${x}px ${y}px`;

/** Half a tile's short side: how far one comes down as it is dealt, or up as it goes alone. */
const lift = ({ w, h }: Rect): Shift => ({ x: 0, y: -Math.min(w, h) / 2 });

function dealt(at: Position, place: Rect): Movement {
  const row = Math.floor((Math.sqrt(8 * at + 1) - 1) / 2);
  return {
    frames: [{ translate: shiftText(lift(place)), opacity: 0 }, { translate: "0px 0px", opacity: 1 }],
    options: { duration: 320, delay: row * 60, easing: STANDARD, fill: "backwards" }
  };
}

function glide(from: Rect, to: Rect): Movement {
  // Over the tiles that are drawn after it, which it may cross.
  return {
    frames: [{ translate: shiftText({ x: from.x - to.x, y: from.y - to.y }), zIndex: 2 }, { translate: "0px 0px", zIndex: 2 }],
    options: { duration: 240, easing: STANDARD }
  };
}

const COME_BACK: Movement = { frames: [{ opacity: 0 }, { opacity: 1 }], options: { duration: 240 } };

function leave({ to }: GoneTile): Movement {
  return {
    frames: [{ translate: "0px 0px", scale: 1, opacity: 1, easing: EXIT }, { opacity: 1, offset: 0.5 }, { translate: shiftText(to), scale: 0.9, opacity: 0 }],
    options: { duration: 280, fill: "forwards" }
  };
}

/** How a tile comes to where it lies now; `null` if it lay there before. */
function comes(before: TilePlace | null, now: TilePlace): Movement | null {
  if (before === null) {
    return COME_BACK;
  }
  return before.place === now.place ? null : glide(before.place, now.place);
}

/** What the last action took away; `before` is the table it was taken from. */
function takenBy({ last, deal }: TableState, before: PyramidPosition, places: PyramidPlaces): GoneTile[] {
  const place = (at: Position): Rect => whereIs(before, at, places)?.place ?? places.tiles[at]!;
  const goes = (at: Position, to: Shift): GoneTile => ({ at, tile: deal[at]!, place: place(at), to });
  switch (last?.kind) {
    case "pair": {
      const [one, other] = [place(last.at), place(last.with)];
      const half = { x: (other.x - one.x) / 2, y: (other.y - one.y) / 2 };
      return [goes(last.at, half), goes(last.with, { x: -half.x, y: -half.y })];
    }
    case "alone":
      return [goes(last.at, lift(place(last.at)))];
    default:
      return [];
  }
}

interface Moves {
  /** By position. */
  readonly movements: readonly (Movement | null)[];
  readonly taken: readonly GoneTile[];
}

const NOTHING: Moves = { movements: [], taken: [] };

function movesOf(before: TableState | null, now: TableState, places: PyramidPlaces): Moves {
  const step = stepBetween(before, now);
  if (step === "deal") {
    return { movements: now.deal.map((_, at) => dealt(at, places.tiles[at]!)), taken: [] };
  }
  if (before === null || step === "open") {
    return NOTHING;
  }
  const [from, to] = [view(before).position, view(now).position];
  const movements = now.deal.map((_, at) => {
    const place = whereIs(to, at, places);
    return place === null ? null : comes(whereIs(from, at, places), place);
  });
  return { movements, taken: now.last === before.last ? [] : takenBy(now, from, places) };
}

function canMove(): boolean {
  return !lessMotion() && typeof HTMLElement.prototype.animate === "function";
}

/** Moves the tiles from what was shown to `state`. `elements` are filled in by who draws them, by position. */
export function usePyramidMotion(state: TableState, places: PyramidPlaces) {
  const elements = useRef<(HTMLElement | null)[]>([]);
  const shown = useRef<TableState | null>(null);
  const [gone, setGone] = useState<readonly GoneTile[]>([]);

  // Before the browser paints: no tile is seen at its new place first, nor missing before it goes.
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = state;
    // The window alone has changed.
    if (before === state) {
      return;
    }
    const { movements, taken } = canMove() ? movesOf(before, state, places) : NOTHING;
    movements.forEach((movement, at) => movement && elements.current[at]?.animate(movement.frames, movement.options));
    // One that was taken back lies on the table again, and those of another game are not seen in this one.
    const now = view(state).position;
    setGone((old) => [...old.filter(({ at, tile }) => tile === state.deal[at] && whereIs(now, at, places) === null), ...taken]);
  }, [state, places]);

  const forget = useCallback((tile: GoneTile) => setGone((old) => old.filter((one) => one !== tile)), []);
  return { elements, gone, forget };
}

/** Lets a tile that is gone go, and tells when it is no longer seen. */
export function useLeaving(element: RefObject<HTMLElement | null>, gone: GoneTile, onEnd: (gone: GoneTile) => void): void {
  useLayoutEffect(() => {
    const { frames, options } = leave(gone);
    const animation = element.current!.animate(frames, options);
    animation.onfinish = () => onEnd(gone);
    return () => animation.cancel();
  }, [element, gone, onEnd]);
}

/** What the last action did is still to be shown: for a moment, and only if the table saw it done. */
export function useNews(last: Last): boolean {
  const [old, setOld] = useState(last);
  useEffect(() => {
    const ms = last === null ? undefined : NEWS_MS[last.kind];
    if (ms === undefined) {
      return;
    }
    const timer = setTimeout(() => setOld(last), ms);
    return () => clearTimeout(timer);
  }, [last]);
  return last !== old;
}
