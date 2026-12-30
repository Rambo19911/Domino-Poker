import { BRIGHTEST_FLASH } from "../slam/ceilings";
import type { Point } from "../slam/geometry";
import { CRYSTAL_ICE_PICTURES } from "../store/shopArt";
import { seed, type TimedFrame } from "./motion";
import type { Motions } from "./motions";
import { light, one, part } from "./parts";
import type { Pieces } from "./sheet";
import { CHUNKS, COAT, FERNS, LID, NEAR } from "./victoryPieces";
import { PLATES, type Plate } from "./victoryPlates";
import { AT, PANE, SOFT, type Extent } from "./victoryTimes";

/** The first three acts of Crystal Victory: frost runs over the table from the winner's place, it is silent, and the ice breaks. */

/** What freezes by itself: a face under a lid, or a tile in its coat. */
export interface Frozen {
  readonly kind: "lid" | "coat";
  /** Its middle, in pixels of the page from the picture's corner. */
  readonly at: Point;
  readonly size: number;
  readonly isLying: boolean;
}

export interface Ice {
  /** The table grows dark under the frost. */
  readonly dim: HTMLElement;
  /** The light that comes from below through the cracks. */
  readonly below: HTMLElement;
  /** A window with a soft edge that grows, and what is seen through it, which stands still. */
  readonly front: HTMLElement;
  readonly behindFront: HTMLElement;
  readonly growing: HTMLElement;
  /** The ice once more, in plates; and what flies out of its depth. */
  readonly plates: HTMLElement;
  readonly air: HTMLElement;
  readonly flash: HTMLElement;
}

const place = (element: HTMLElement, { x, y }: Point): HTMLElement => {
  Object.assign(element.style, { left: `${x}px`, top: `${y}px` });
  return element;
};

/** `seat`: the winner's place. The ice lies as it will break, wherever the frost comes from. */
export function iceParts({ struck }: Extent, seat: Point): Ice {
  const pane = place(light("icyPane"), { x: struck.x - seat.x, y: struck.y - seat.y });
  const behindFront = part("icyThrough", pane);
  const plates = part("icyPlates");
  const [whole, broken] = CRYSTAL_ICE_PICTURES;
  pane.style.setProperty("--ice", `url(${whole})`);
  plates.style.setProperty("--broken-ice", `url(${broken})`);
  return {
    dim: light("icyDim"),
    below: light("icyBelow"),
    front: place(part("icyFront", behindFront), seat),
    behindFront,
    growing: part("icyFerns"),
    plates,
    air: part("icyPlates icyChunks"),
    flash: light("icyFlash")
  };
}

/** So far from the middle of its window the frost is thick, in pixels. */
const THICK = 690;
/** The window as it begins to grow, as a part of its size. */
const BUD = 0.03;
/** In equal steps of growth, not of time: so the window and what is seen through it never drift apart between two of them. */
const STEPS = 60;
/** The larger, the longer the frost lingers at the winner. */
const LINGERS = 1.25;
const FROM_MS = 30;
const RUNS_MS = AT.frozen - 60;

/** Frost runs over the table, ferns shoot ahead of it, and faces and tiles freeze as it reaches them. */
export function freeze(motions: Motions, { dim, front, behindFront, growing }: Ice, { wide, high, isSmall, pane }: Extent, seat: Point, frozen: readonly Frozen[]): void {
  const far = ({ x, y }: Point): number => Math.hypot(x - seat.x, y - seat.y);
  const farthest = Math.max(...[0, wide].flatMap((x) => [0, high].map((y) => far({ x, y }))));
  const whole = farthest / THICK;
  const steps = Array.from({ length: STEPS + 1 }, (_, nth) => ({ size: BUD * (whole / BUD) ** (nth / STEPS), offset: (nth / STEPS) ** (1 / LINGERS) }));
  /** When the frost comes to what lies so far from the winner. */
  const reaches = (distance: number): number => FROM_MS + RUNS_MS * Math.min(1, Math.max(0, Math.log(distance / THICK / BUD) / Math.log(whole / BUD)) ** (1 / LINGERS));

  motions.plays(front, steps.map(({ size, offset }) => ({ transform: `scale(${size})`, offset })), FROM_MS, RUNS_MS);
  motions.plays(behindFront, steps.map(({ size, offset }) => ({ transform: `scale(${1 / size})`, offset })), FROM_MS, RUNS_MS);
  motions.plays(dim, [{ opacity: 0 }, { opacity: 1 }], 0, AT.frozen, { easing: "ease-in" });

  for (let nth = 0; nth < (isSmall ? 12 : 26); nth++) {
    const chance = (of: number): number => seed(nth * 7 + of);
    const distance = farthest * (0.05 + 0.9 * ((nth + chance(1)) / 26));
    const way = Math.PI * 2 * chance(2) + nth * 2.4;
    const at = { x: seat.x + distance * Math.cos(way), y: seat.y + distance * Math.sin(way) };
    if (!isNear(at, wide, high)) continue;
    const fern = one(FERNS, nth);
    const root = place(part("icyRoot", fern), at);
    Object.assign(root.style, { rotate: `${(way * 180) / Math.PI + 90 + (chance(3) - 0.5) * 70}deg`, scale: String((0.42 + 0.55 * chance(4)) * Math.max(0.55, pane)) });
    growing.append(root);
    motions.plays(fern, [{ transform: "scale(.1, .05)", opacity: 0.4 }, { transform: "none", opacity: 1 }], Math.max(0, reaches(distance) - 130), 250, { easing: SOFT });
  }
  for (const { kind, at, size, isLying } of frozen) {
    const coat = one(kind === "lid" ? LID : COAT);
    const root = place(part("icyRoot", coat), at);
    Object.assign(root.style, { scale: String(size), rotate: isLying ? "90deg" : "" });
    growing.append(root);
    motions.plays(coat, [{ transform: "scale(1.35)", opacity: 0 }, { transform: "none", opacity: 1 }], reaches(Math.max(40, far(at))), 150, { easing: SOFT });
  }
  // The plates have taken its place.
  for (const gone of [front, growing]) motions.plays(gone, [{ opacity: 1 }, { opacity: 0 }], AT.breaks, 1);
}

const isNear = ({ x, y }: Point, wide: number, high: number): boolean => x > -60 && y > -60 && x < wide + 60 && y < high + 60;

/** Light comes through the cracks, and is let out as the ice breaks. `scene` is struck twice, unless it is to be steady (null). */
export function lightUp(motions: Motions, { below, flash }: Ice, { unit }: Extent, scene: HTMLElement | null): void {
  motions.plays(below, [{ opacity: 0, transform: "scale(.12)" }, { opacity: 0.7, transform: "scale(.35)", offset: 0.25 }, { opacity: 1, transform: "scale(1)" }], AT.cracks, AT.breaks - AT.cracks + 120, { easing: "ease-in" });
  motions.plays(flash, [{ opacity: 0 }, { opacity: BRIGHTEST_FLASH, offset: 0.12 }, { opacity: 0 }], AT.breaks - 30, 420, { easing: "ease-out" });
  if (scene !== null) motions.timed(scene, [{ at: AT.cracks - 1, transform: "none" }, ...struck(AT.cracks, 3 * unit, 160), ...struck(AT.breaks, 11 * unit, 420)]);
}

/** It swings out by so many pixels, and comes to rest. */
const struck = (from: number, by: number, ms: number): TimedFrame[] =>
  [1, -0.8, 0.55, -0.36, 0.2, -0.1, 0].map((part, nth) => ({ at: from + (nth * ms) / 6, transform: `translate(${part * by * (nth % 2 === 1 ? 0.6 : 1)}px, ${part * by * 0.7}px)` }));

/** How far the viewer's eye is from the ice, in its pixels. */
const EYE = 1200;
/** The parts of a flight that are written out: the browser goes straight from one to the next. */
const FLIGHT = [0, 0.05, 0.12, 0.22, 0.36, 0.54, 0.76, 1] as const;

/** Something that flies past the viewer. */
interface Flying {
  /** Its own middle, seen from where the ice was struck. */
  readonly middle: Point;
  readonly way: Point;
  readonly far: number;
  /** How near it comes to the eye. */
  readonly near: number;
  /** The way things fall in the picture, and how far. */
  readonly falls: Point;
  readonly turns: readonly [x: number, y: number, z: number];
  readonly size?: number;
}

/** Where it is when `gone` of its flight is behind it: thrown out fast, and slower and lower from then on. */
function flownBy({ middle, way, far, near, falls, turns, size = 1 }: Flying, gone: number): string {
  const thrown = far * ((1 - Math.exp(-3.4 * gone)) / (1 - Math.exp(-3.4)));
  const [x, y] = [middle.x + way.x * thrown + falls.x * gone ** 2, middle.y + way.y * thrown + falls.y * gone ** 2];
  const z = near * (0.22 * gone + 0.78 * gone ** 1.7);
  const [turnX, turnY, turnZ] = turns.map((turn) => turn * gone);
  return `translate(${-middle.x}px, ${-middle.y}px) perspective(${EYE}px) translate3d(${x}px, ${y}px, ${z}px) rotateX(${turnX}deg) rotateY(${turnY}deg) rotateZ(${turnZ}deg) scale(${size})`;
}

const flight = (body: Flying): Keyframe[] => FLIGHT.map((offset) => ({ offset, transform: flownBy(body, offset) }));

/** So many times the plates are made in parts, one after another. */
export const SHARES = 5;

/** The ice cracks from the middle outwards, and then all of it flies. `share`: which part of its plates. */
export function shatter(motions: Motions, { plates }: Ice, { isUpright }: Extent, share: number): void {
  const count = Math.ceil(PLATES.length / SHARES);
  PLATES.slice(share * count, (share + 1) * count).forEach((plate, nth) => breakOff(motions, plates, plate, { nth: share * count + nth, isUpright }));
}

function breakOff(motions: Motions, plates: HTMLElement, plate: Plate, { nth, isUpright }: { readonly nth: number; readonly isUpright: boolean }): void {
  const chance = (of: number): number => seed(nth * 19 + of);
  const { element, middle } = plateOf(plate);
  plates.append(element);
  const out = Math.hypot(middle.x, middle.y) || 1;
  // Some come so near that they pass the eye.
  const near = nth % 9 === 4 ? 980 : 260 + 520 * chance(3);
  const fall = 170 + 260 * chance(5);
  const body: Flying = {
    middle,
    way: { x: middle.x / out + (chance(1) - 0.5) * 0.5, y: middle.y / out + (chance(2) - 0.5) * 0.5 },
    far: 330 + 620 * chance(4) + out * 0.35,
    near,
    // In an upright picture the pane lies on its side.
    falls: isUpright ? { x: fall, y: 0 } : { x: 0, y: fall },
    turns: [(chance(6) - 0.5) * 300, (chance(7) - 0.5) * 300, (chance(8) - 0.5) * 200]
  };
  const lasts = 900 + 420 * chance(9);
  const passes = near > 700 ? 0.52 : 0.74;
  const flies = AT.breaks + Math.min(110, out * 0.1);
  const cracks = AT.cracks + (out / (Math.hypot(PANE.wide, PANE.high) / 2)) ** 0.8 * (AT.breaks - AT.cracks - 70);
  motions.plays(element, flight(body), flies, lasts);
  motions.timed(element, [
    { at: cracks, opacity: 0 },
    { at: cracks + 45, opacity: 1 },
    { at: flies + lasts * (passes - 0.22), opacity: 1 },
    { at: flies + lasts * Math.min(1, passes + 0.2), opacity: 0 }
  ]);
}

/** One plate, cut out of the picture of the broken ice, and its middle. */
function plateOf(plate: Plate): { readonly element: HTMLElement; readonly middle: Point } {
  const [xs, ys] = [plate.map(({ x }) => x), plate.map(({ y }) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // The shape is cut on what lies inside: cut on what moves, each of a hundred plates would cost the graphics card a sheet of its own in every frame.
  const shape = light("icyShape");
  Object.assign(shape.style, {
    backgroundPosition: `${-(left + PANE.wide / 2)}px ${-(top + PANE.high / 2)}px`,
    clipPath: `polygon(${plate.map(({ x, y }) => `${x - left}px ${y - top}px`).join(", ")})`
  });
  const element = part("icyPlate", shape);
  Object.assign(element.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
  return { element, middle: { x: (left + right) / 2, y: (top + bottom) / 2 } };
}

/** Chunks fly out of the depth of the ice, and a few so near to the eye that they are only light and colour. */
export function scatter(motions: Motions, { air }: Ice, { isSmall }: Extent): void {
  for (let nth = 0; nth < (isSmall ? 18 : 40); nth++) {
    const chance = (of: number): number => seed(nth * 23 + of);
    const way = Math.PI * 2 * ((nth * 0.618) % 1);
    const out = 30 + 260 * chance(1);
    throwOut(motions, air, CHUNKS, nth, {
      body: {
        middle: { x: out * Math.cos(way), y: out * Math.sin(way) },
        way: { x: Math.cos(way), y: Math.sin(way) },
        far: 420 + 780 * chance(2),
        near: 200 + 640 * chance(3),
        falls: { x: 0, y: 260 + 260 * chance(4) },
        turns: [(chance(5) - 0.5) * 160, (chance(6) - 0.5) * 160, (chance(7) - 0.5) * 620],
        size: 0.32 + 0.62 * chance(8) ** 1.5
      },
      from: AT.breaks + 70 * chance(9),
      lasts: 850 + 420 * chance(4),
      passes: 0.72,
      seen: 1
    });
  }
  for (let nth = 0; nth < (isSmall ? 4 : 7); nth++) {
    const chance = (of: number): number => seed(nth * 29 + of + 5);
    const way = Math.PI * 2 * ((nth * 0.382 + 0.07) % 1);
    throwOut(motions, air, NEAR, nth, {
      body: {
        middle: { x: 110 * Math.cos(way), y: 90 * Math.sin(way) },
        way: { x: Math.cos(way), y: Math.sin(way) * 0.8 },
        far: 760 + 500 * chance(1),
        near: 760,
        falls: { x: 0, y: 90 },
        turns: [0, 0, (chance(3) - 0.5) * 260],
        size: 1.25 + 0.9 * chance(4)
      },
      from: AT.breaks + 20 + nth * 55,
      lasts: 560 + 160 * chance(5),
      passes: 0.62,
      seen: 0.9
    });
  }
}

interface Thrown {
  readonly body: Flying;
  readonly from: number;
  readonly lasts: number;
  /** The part of its flight at which it passes the eye. */
  readonly passes: number;
  readonly seen: number;
}

/** Its way and how it is seen are one motion: so the page has half as many beginnings and ends to see to. */
function throwOut(motions: Motions, air: HTMLElement, of: Pieces, nth: number, { body, from, lasts, passes, seen }: Thrown): void {
  const piece = place(part("icyChunk", one(of, nth)), body.middle);
  air.append(piece);
  const fades = [[0, 0], [0.04, seen], [passes - 0.2, seen], [Math.min(1, passes + 0.2), 0], [1, 0]].map(([offset, opacity]): Keyframe => ({ offset: offset!, opacity: opacity! }));
  motions.plays(piece, [...flight(body), ...fades].sort((a, b) => Number(a.offset) - Number(b.offset)), from, lasts);
}
