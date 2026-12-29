import { chance } from "../parcels/curves";
import { PARCEL_COIN } from "../parcels/parcelFiles";
import { loadPicture } from "../slam/picture";
import { effectsAllowed } from "./motion";

/**
 * What flies from one place on the page to another: coins here, a crown in `crownFlight.ts`. It lies over everything, takes
 * no press, and nothing waits for it: what it tells of has happened already. The whole way is worked out before it starts,
 * and the browser moves the pictures along it by itself, also while the page is busy.
 */

// ---- the air ----

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** One thing in the air, and its way: how it is drawn at each step, the steps being as long as each other. */
export interface Flying {
  readonly picture: HTMLElement;
  readonly frames: readonly { readonly transform: string; readonly opacity: number }[];
  /** So many milliseconds after the first one. */
  readonly starts: number;
  readonly lasts: number;
}

/** Longer than this nothing is in the air. */
const LONGEST_MS = 900;

interface Flight {
  readonly to: readonly Element[];
  /** When the first of them is there, and when the last. */
  readonly lands: readonly [first: number, last: number];
  readonly end: () => void;
}
const flights = new Set<Flight>();

/** Sends them off, all on one layer, `waits` from now. `meanwhile`: what else moves with them, and stops when they do. */
export function fly(things: readonly Flying[], to: readonly Element[], { waits = 0, meanwhile = [] }: { readonly waits?: number; readonly meanwhile?: readonly Animation[] } = {}): void {
  const layer = document.createElement("div");
  layer.className = "flights";
  layer.setAttribute("aria-hidden", "true");
  layer.append(...things.map(({ picture }) => picture));
  document.body.append(layer);
  const moves = things.map(({ picture, frames, starts, lasts }) => picture.animate(frames.map((frame, nth) => ({ ...frame, offset: nth / (frames.length - 1) })), { delay: waits + starts, duration: lasts }));
  const isOver = new AbortController();
  const end = (): void => {
    isOver.abort();
    clearTimeout(timer);
    [...moves, ...meanwhile].forEach((move) => move.cancel());
    layer.remove();
    flights.delete(flight);
  };
  const timer = setTimeout(end, waits + LONGEST_MS);
  const lands = things.map(({ starts, lasts }) => performance.now() + waits + starts + lasts);
  const flight: Flight = { to, end, lands: [Math.min(...lands), Math.max(...lands)] };
  flights.add(flight);
  // Whoever comes back sees how it is, and not how it came to be; and in a window of another size the places are elsewhere.
  document.addEventListener("visibilitychange", end, { signal: isOver.signal });
  window.addEventListener("resize", end, { signal: isOver.signal });
}

/** What they fly over is closed. */
export const endFlights = (): void => flights.forEach(({ end }) => end());

const onWayTo = (place: Element | null): readonly Flight[] => [...flights].filter(({ to }) => place !== null && to.includes(place));

/** In so many milliseconds the last one on its way to this place is there; 0: none is on its way. */
export const landsIn = (place: Element | null): number => Math.max(0, ...onWayTo(place).map(({ lands }) => lands[1] - performance.now()));

/** In so many the first one is; 0: it is there already, or none comes. */
export function firstLandsIn(place: Element | null): number {
  const theirs = onWayTo(place);
  return theirs.length === 0 ? 0 : Math.max(0, Math.min(...theirs.map(({ lands }) => lands[0])) - performance.now());
}

/** Something can be seen to fly now. */
export const canFly = (): boolean => effectsAllowed() && !document.hidden;

const middleOf = ({ left, top, width, height }: DOMRect): Point => ({ x: left + width / 2, y: top + height / 2 });
const holds = ({ left, top, right, bottom }: Pick<DOMRect, "left" | "top" | "right" | "bottom">, { x, y }: Point): boolean => x >= left && x <= right && y >= top && y <= bottom;

/** Where a place is, as long as its middle is on the screen and has not been scrolled out of the list it stands in. */
export function seenAt(place: Element | null): DOMRect | null {
  const box = place?.getBoundingClientRect();
  if (!place || !box || box.width === 0) return null;
  const middle = middleOf(box);
  const isOnScreen = holds({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }, middle);
  return isOnScreen && !isScrolledAway(place, middle) ? box : null;
}

function isScrolledAway(place: Element, middle: Point): boolean {
  for (let around = place.parentElement; around !== null; around = around.parentElement) {
    if (/auto|scroll/u.test(getComputedStyle(around).overflowY) && !holds(around.getBoundingClientRect(), middle)) return true;
  }
  return false;
}

/** A square picture, or the square of a sheet that begins `left` of its own pixels in, drawn once and as sharp as the screen is. */
export function drawStill(picture: HTMLImageElement, size: number, left = 0): HTMLElement {
  const canvas = document.createElement("canvas");
  const side = picture.naturalHeight;
  canvas.width = canvas.height = Math.round(size * Math.min(window.devicePixelRatio || 1, 2));
  // Where it is said to be, its middle is.
  Object.assign(canvas.style, { width: `${size}px`, height: `${size}px`, margin: `${-size / 2}px` });
  canvas.getContext("2d")?.drawImage(picture, left, 0, side, side, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** A sum has changed: one beat, `after` so many milliseconds. */
export function beat(sum: Element | null, after: number): void {
  if (effectsAllowed()) sum?.animate?.([{ transform: "none" }, { transform: "scale(1.07)", offset: 0.35 }, { transform: "none" }], { delay: after, duration: 520, easing: "ease-out" });
}

/** With the flight before it, it is over within a second. */
const GLIDE_MS = 400;

/** What is drawn in another way than before, a bar or a row, goes over from the first of `frames`, how it was, to the last, how it is, `after` so many milliseconds; until then it is seen as it was. */
export const glide = (part: Element | null, frames: Keyframe[], after: number): Animation | undefined =>
  canFly() ? part?.animate?.(frames, { delay: after, duration: GLIDE_MS, easing: "ease-in-out", fill: "backwards" }) : undefined;

// ---- coins ----

/** So many are in the air for one place, and for all of them together. */
const MOST = 12;
const MOST_IN_ALL = 28;
/** The last one starts so much after the first. */
const SPREAD_MS = 250;
const STEPS = 30;
/** Of the coin's picture, which shows it as it turns, so many of the first turns show its face. */
const TURNS = 4;
/** Seen from its edge a coin is still so wide, by its height. */
const EDGE = 0.22;

let coin: HTMLImageElement | null = null;

/** Asks for the coin's picture, to have it when the first one flies: without it none does. */
export function bringCoin(): void {
  if (coin !== null) return;
  loadPicture(PARCEL_COIN).then(
    (came) => void (coin = came),
    () => undefined
  );
}

/** Coins fly out of one place into another, or some of them into each of several. What is not on the screen now sends and gets none. */
export function coinFlight(from: Element | null, to: readonly (Element | null)[], sum: number): void {
  const start = seenAt(from);
  const ends = to.flatMap((place) => {
    const box = seenAt(place);
    return box === null ? [] : [{ place: place!, box }];
  });
  if (!canFly() || coin === null || start === null || ends.length === 0 || sum <= 0) return;
  const picture = coin;
  const count = coinsFor(sum, ends.length) * ends.length;
  // Two gifts at once are two flights, and not one that hides the other.
  const others = flights.size * MOST_IN_ALL;
  const things = Array.from({ length: count }, (_, nth): Flying => {
    const { box } = ends[nth % ends.length]!;
    return { ...coinWay(others + nth, start, box), picture: drawStill(picture, sizeFor(start, box), picture.naturalHeight * (nth % TURNS)), starts: count === 1 ? 0 : (nth / (count - 1)) * Math.min(SPREAD_MS, count * 30) };
  });
  fly(things, ends.map(({ place }) => place));
}

/** More for a larger sum, but no more than there are, or than one can look at. */
const coinsFor = (sum: number, places: number): number => Math.min(sum, 3 + String(sum).length, MOST, Math.max(2, Math.floor(MOST_IN_ALL / places)));

/** As large as those in the picture of the safe look from near, and in a small place smaller. */
const sizeFor = (from: DOMRect, to: DOMRect): number => Math.max(18, Math.min(48, Math.max(from.height, to.height) * 0.31));

/** Thrown up a little, and falling from there: as fast as a thing with a weight does. */
function coinWay(nth: number, start: DOMRect, end: DOMRect): Pick<Flying, "frames" | "lasts"> {
  const [from, to] = [near(start, nth, 1), near(end, nth, 2)];
  const far = Math.hypot(to.x - from.x, to.y - from.y);
  const top = Math.max(12, Math.min(from.y, to.y) - (30 + far * 0.05) * (0.8 + 0.4 * chance(nth * 5)));
  const [rises, falls] = [Math.max(0, from.y - top), Math.max(0, to.y - top)];
  const turnsAt = Math.sqrt(rises) / (Math.sqrt(rises) + Math.sqrt(falls));
  const heightAt = (way: number): number => (way < turnsAt ? top + rises * (1 - way / turnsAt) ** 2 : top + falls * ((way - turnsAt) / (1 - turnsAt)) ** 2);
  const aside = bowFor(from, to) * (0.4 + 0.6 * chance(nth * 19));
  const [lean, first, turned] = [-24 + 48 * chance(nth * 7), Math.PI * chance(nth * 11), Math.PI * (2.2 + 1.4 * chance(nth * 13))];
  const frames = Array.from({ length: STEPS + 1 }, (_, step) => {
    const way = step / STEPS;
    const [x, y, large] = [from.x + (to.x - from.x) * way + aside * Math.sin(Math.PI * way), heightAt(way), largeAt(way)];
    const wide = Math.max(EDGE, Math.abs(Math.cos(first + turned * way)));
    return {
      transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${lean.toFixed(1)}deg) scale(${(large * wide).toFixed(3)}, ${large.toFixed(3)})`,
      opacity: step === 0 || step === STEPS ? 0 : 1
    };
  });
  return { frames, lasts: Math.max(400, Math.min(540, 360 + far * 0.24)) };
}

/** Straight up or down there would be no arc to see, but a pillar of coins: there they swing out to where the screen has more room. */
const bowFor = (from: Point, to: Point): number => Math.min(130, Math.max(0, Math.abs(to.y - from.y) - Math.abs(to.x - from.x)) * 0.4) * (from.x < window.innerWidth / 2 ? 1 : -1);

/** Somewhere about the middle of a place. */
function near({ left, top, width, height }: DOMRect, nth: number, salt: number): Point {
  const [aside, down] = [chance(nth * 3 + salt) - 0.5, chance(nth * 17 + salt) - 0.5];
  return { x: left + width / 2 + aside * Math.min(width * 0.4, 44), y: top + height / 2 + down * Math.min(height * 0.3, 30) };
}

/** It grows as it comes out, and is smaller where it goes in. */
const largeAt = (way: number): number => Math.min(1, 0.55 + way * 4, 0.6 + (1 - way) * 2.4);
