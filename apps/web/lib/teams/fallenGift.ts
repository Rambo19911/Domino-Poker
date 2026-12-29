import type { ParcelArt } from "../parcels/art";
import { clamp, easeOut } from "../parcels/curves";
import { drawShut } from "../parcels/draw";
import { drawSpot } from "../parcels/lights";
import type { ParcelKind } from "../parcels/parcelKind";
import { arrivalPose, REST, stirLasts, stirPose, type Pose } from "../parcels/pose";
import { WRAPPINGS } from "../parcels/wrappings";
import type { Pen } from "../slam/particles";

/**
 * A wrapped gift falls out of the crystal and stands before it. The box is that of the lobby, with the same poses; there it is
 * opened. Times are in milliseconds since it came out.
 */

interface Point {
  readonly x: number;
  readonly y: number;
}
export interface GiftWay {
  /** The heart of the crystal, and where it stands in the end. */
  readonly from: Point;
  readonly to: Point;
  /** The side of its picture there. */
  readonly size: number;
  /** Which of them it is: they do not fall alike, nor stir together. */
  readonly nth: number;
}

/** So many have room side by side; more than two are smaller. */
export const MOST_GIFTS = 4;
/** Where they stand, by the size of the crystal's picture: on the marble before the pedestal, in one row, `nth` of so many. */
export function wayOf({ width, height }: { readonly width: number; readonly height: number }, heart: number, nth: number, of: number): GiftWay {
  const size = width * (of > 2 ? 0.27 : 0.36);
  return { from: { x: width / 2, y: height * heart }, to: { x: width / 2 + (nth - (of - 1) / 2) * size * 0.86, y: height * 0.872 }, size, nth };
}

const FALL_MS = 560;
/** Its landing is the one of the lobby, whose fall is this long. */
const LOBBY_FALL_MS = 340;
const LANDS_MS = 900;
/** Then it stands still, and stirs once. */
const STIRS_AT_MS = 1_500;
const STIRS_APART_MS = 1_100;

export interface GiftAt {
  readonly foot: Point;
  readonly size: number;
  readonly pose: Pose;
  readonly seen: number;
}

/** Where it is, and how it holds itself. */
export function giftAt(ms: number, { from, to, size, nth }: GiftWay): GiftAt {
  if (ms >= FALL_MS) return { foot: to, size, pose: standing(ms, nth), seen: 1 };
  const way = clamp(ms / FALL_MS);
  const large = size * (0.22 + 0.78 * easeOut(way));
  // Thrown up a little as it comes out, and falling from there.
  const up = (to.y - from.y) * (1 - way) * (1 + 1.25 * way);
  const side = nth % 2 === 0 ? 1 : -1;
  return {
    foot: { x: from.x + (to.x - from.x) * way, y: to.y },
    size: large,
    pose: { ...REST, y: -up / large, turn: side * 0.5 * Math.sin(Math.PI * way), bow: side * -0.2 * way, tall: 1 + 0.08 * way, wide: 1 - 0.07 * way },
    seen: clamp(ms / 90)
  };
}

function standing(ms: number, nth: number): Pose {
  if (ms < FALL_MS + LANDS_MS) return arrivalPose(ms - FALL_MS + LOBBY_FALL_MS);
  const stirred = ms - FALL_MS - STIRS_AT_MS - nth * STIRS_APART_MS;
  return stirred > 0 && stirred < stirLasts(nth) ? stirPose(nth, stirred) : REST;
}

/** In so many milliseconds from `ms` on it moves again; 0: it does now; `null`: no more. */
export function movesIn(ms: number, nth: number): number | null {
  if (ms < FALL_MS + LANDS_MS) return 0;
  const stirs = FALL_MS + STIRS_AT_MS + nth * STIRS_APART_MS;
  if (ms < stirs) return stirs - ms;
  return ms < stirs + stirLasts(nth) ? 0 : null;
}

function drawGift(pen: Pen, kind: ParcelKind, art: ParcelArt, way: GiftWay, ms: number): void {
  const { width, height } = pen.canvas;
  pen.save();
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, width, height);
  pen.restore();
  // The crystal opens for it in the light of what is in the box.
  const light = way.size * 0.9;
  drawSpot(pen, way.from.x, way.from.y, light, light, WRAPPINGS[kind].light, 0.9 * Math.exp(-ms / 220));
  drawShut(pen, { kind, art, ...giftAt(ms, way) });
}

/** Lets it fall `after` so many milliseconds. `isStill`: it stands there at once, and does not stir. Answers how to stop it. */
export function letFall(pen: Pen, kind: ParcelKind, art: ParcelArt, way: GiftWay, after: number, isStill: boolean): () => void {
  if (isStill) {
    drawGift(pen, kind, art, way, Infinity);
    return () => undefined;
  }
  const began = performance.now() + after;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = (): void => {
    const ms = Math.max(0, performance.now() - began);
    drawGift(pen, kind, art, way, ms);
    const next = movesIn(ms, way.nth);
    if (next === 0) frame = requestAnimationFrame(show);
    else if (next !== null) timer = setTimeout(show, next);
  };
  timer = setTimeout(show, after);
  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
}
