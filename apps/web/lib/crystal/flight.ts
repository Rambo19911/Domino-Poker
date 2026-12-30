import type { Place } from "../slam/tableTiles";
import { burst } from "./burst";
import { SHEET, SPLINTERS, TILE, type Turn } from "./frozenCrest";
import { goesWith, once } from "./motion";

/** From the hand to the table, and the part of it after which the tile shows its face. */
const FLIGHT_MS = 430;
const HALF = 0.52;
/** How much it rises on its way, and how much larger it is then. */
const RISE = 16;
const NEAR = 1.24;

/** How a tile is laid: where its middle is from the middle of its place on the table, how far it is turned, how large it is, and how much of its width is seen. */
interface Pose {
  readonly x: number;
  readonly y: number;
  readonly turn: number;
  readonly size: number;
  readonly seen: number;
}

const transformOf = ({ x, y, turn, size, seen }: Pose, isLying: boolean): string =>
  `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${isLying ? size : size * seen}, ${isLying ? size * seen : size})`;

export interface Flight {
  readonly from: { readonly centre: Place["centre"]; readonly turn: Turn };
  /** Where its face lies on the table already. */
  readonly to: Place;
}

interface Frames {
  readonly back: Keyframe[];
  /** The crest in the back, which stays upright. */
  readonly crest: Keyframe[];
  /** Of the face as the table lays it: it is not seen until the tile turns over. */
  readonly face: Keyframe[];
  /** Where the tile turns over, from the middle of its place. */
  readonly turnsAt: { readonly x: number; readonly y: number };
}

export function flightFrames({ from, to }: Flight): Frames {
  const isLying = to.width > to.height;
  const lies = isLying ? (from.turn < 0 ? -90 : 90) : 0;
  // A table that is not on the screen has no size.
  const lands = Math.min(to.width, to.height) / TILE.width || 1;
  const away = { x: from.centre.x - to.centre.x, y: from.centre.y - to.centre.y };
  /** `left`: how much of its way is before it. */
  const pose = (left: number, near: number, seen: number): Pose => ({
    x: away.x * left,
    y: away.y * left - (left === 1 ? 0 : RISE * Math.min(1, left / 0.4)),
    turn: lies + (from.turn - lies) * left,
    size: near * (lands + (1 - lands) * left),
    seen
  });
  const turns = pose(0.4, NEAR, 0);
  const backs = [
    [pose(1, 1, 1), { offset: 0, easing: "cubic-bezier(.4,0,.8,.6)" }],
    [pose(0.5, NEAR - 0.02, 1), { offset: HALF * 0.72, easing: "ease-in" }],
    [turns, { offset: HALF }],
    [turns, { offset: 1 }]
  ] as const;
  const face = (at: Pose, more: Keyframe): Keyframe => ({ transform: transformOf({ ...at, turn: at.turn - lies, size: at.size / lands }, isLying), opacity: 1, ...more });
  return {
    back: backs.map(([at, when]) => ({ transform: transformOf(at, false), ...when })),
    crest: backs.map(([at, when]) => ({ rotate: `${-at.turn}deg`, ...when })),
    face: [face(turns, {}), face(pose(0.2, 1.2, 1), { offset: 0.45 }), { transform: "none", opacity: 1 }],
    turnsAt: turns
  };
}

/** A tile flies out of a hand and turns over on its way, and the crystal breaks off it. `back`: its back, for this flight only; `air`: what it flies in, with the corner of the table as its own. */
export function fly(air: HTMLElement, back: HTMLElement, face: HTMLElement, flight: Flight): void {
  const { centre } = flight.to;
  const frames = flightFrames(flight);
  Object.assign(back.style, { left: `${centre.x - TILE.width / 2}px`, top: `${centre.y - TILE.height / 2}px` });
  air.append(back);
  goesWith(back, once(back, frames.back, FLIGHT_MS, { fill: "forwards" }));
  const crest = back.querySelector(".frozenCrest");
  if (crest !== null) once(crest, frames.crest, FLIGHT_MS, { fill: "forwards" });

  const turnsAfter = FLIGHT_MS * HALF;
  once(face, frames.face, FLIGHT_MS - turnsAfter + 60, { delay: turnsAfter, fill: "backwards", easing: "ease-out" });

  const spot = document.createElement("span");
  spot.className = "frozenBreaks";
  Object.assign(spot.style, { left: `${centre.x + frames.turnsAt.x}px`, top: `${centre.y + frames.turnsAt.y}px` });
  air.append(spot);
  // As long as the last splinter flies.
  goesWith(spot, once(spot, [{ opacity: 1 }, { opacity: 1 }], 1200));
  burst(spot, { sheet: SHEET, pieces: SPLINTERS, count: 10, far: 120, nth: Math.round(centre.x + flight.from.centre.y), delay: turnsAfter - 20 });
}
