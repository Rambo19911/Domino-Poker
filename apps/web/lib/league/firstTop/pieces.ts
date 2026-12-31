import { mix } from "../../effects/strike/moments";
import { chance, part } from "../../parcels/curves";
import { MOMENTS, type Places } from "./moments";

/** What flies in the scene of the first time on the highest level: molten gold, dust and leaves, each where it is by the time alone. */

/** A piece in the sheet they all lie on: its left and upper edge, its width and its height. */
type Box = readonly [x: number, y: number, wide: number, high: number];

const DROPS: readonly Box[] = [[221, 0, 55, 242], [333, 0, 49, 237], [384, 0, 66, 232], [116, 0, 48, 253], [0, 0, 56, 276], [166, 0, 53, 243], [278, 0, 53, 239], [58, 0, 56, 273]];
const LEAVES: readonly Box[] = [[0, 278, 94, 65], [794, 0, 81, 71], [520, 0, 64, 82], [96, 278, 119, 65], [877, 0, 133, 67], [586, 0, 83, 79], [217, 278, 95, 63], [671, 0, 121, 78], [314, 278, 85, 60], [452, 0, 66, 124]];
const CRUMBS: readonly Box[] = [[626, 278, 45, 28], [521, 278, 46, 32], [485, 278, 34, 37], [401, 278, 42, 45], [445, 278, 38, 45], [569, 278, 55, 32]];

export interface Piece {
  readonly box: Box;
  /** Its middle. */
  readonly x: number;
  readonly y: number;
  /** The longer side of its picture, in pixels. */
  readonly large: number;
  /** So much wider and longer than that. */
  readonly flat: number;
  readonly long: number;
  readonly turn: number;
  readonly seen: number;
}

const { strike, lands, end } = MOMENTS;
const ROUND = 2 * Math.PI;
/** Turned by so much, no two in a row lie side by side. */
const GOLDEN_ANGLE = 2.39996;
const between = (nth: number, from: number, to: number): number => mix(from, to, chance(nth));
const pieceOf = (sheet: readonly Box[], nth: number): Box => sheet[nth % sheet.length]!;

const [FLOWING, FLIGHT] = [54, 0.46];
/** From beyond the edges of the window into the medal, thickest just before the blow. */
function flowing(nth: number, time: number, { struck, medal, wide, high }: Places): Piece | null {
  const from = mix(-0.34, strike - 0.1 - FLIGHT, (nth / FLOWING) ** 0.8) + chance(nth) * 0.05;
  const way = (time - from) / FLIGHT;
  if (way <= 0 || way >= 1) return null;
  const [reach, rim] = [Math.hypot(wide, high) * 0.56, medal * struck.size * 0.4];
  const angle = nth * GOLDEN_ANGLE + chance(nth + 50) * 0.5;
  const bend = (chance(nth + 90) - 0.5) * 1.1;
  const placeAt = (along: number): readonly [number, number] => {
    const [away, turned] = [mix(reach, rim * 0.55, along ** 1.7), angle + bend * (1 - along) ** 2];
    return [struck.x + away * Math.cos(turned), struck.y + away * Math.sin(turned)];
  };
  const [[x, y], [nextX, nextY]] = [placeAt(way), placeAt(Math.min(1, way + 0.02))];
  return {
    box: pieceOf(DROPS, nth),
    x,
    y,
    large: medal * between(nth + 130, 0.1, 0.21) * (1 - 0.35 * part(way, 0.8, 1)) * 1.6,
    flat: 1,
    long: 1 + 1.1 * way * way,
    turn: Math.atan2(nextX - x, y - nextY),
    seen: part(way, 0, 0.06) * (1 - part(way, 0.93, 1))
  };
}

const THROWN = 46;
/** What was too much is thrown out of the medal by the blow, over the edges of the window. */
function thrown(nth: number, time: number, { struck, medal }: Places): Piece | null {
  const lasts = between(nth + 900, 0.45, 0.95);
  const way = (time - strike) / lasts;
  if (way <= 0 || way >= 1) return null;
  const angle = ((nth + chance(nth + 910) * 0.8) / THROWN) * ROUND;
  const far = medal * struck.size * (0.46 + between(nth + 920, 0.7, 2.3) * (1 - (1 - way) ** 2.2));
  return {
    box: pieceOf(DROPS, nth * 3),
    x: struck.x + far * Math.cos(angle),
    y: struck.y + far * Math.sin(angle) + medal * 0.5 * (way * lasts) ** 2,
    large: medal * between(nth + 930, 0.08, 0.24) * (1 - 0.55 * way),
    flat: 1,
    long: 1 + 1.6 * (1 - way) ** 3,
    turn: angle + ROUND / 4,
    seen: 1 - part(way, 0.6, 1)
  };
}

const CRUMBLED = 90;
/** Dust and splinters of the blow; every fourth is thrown up from the marble as the trophy lands, and does not fall through it. */
function crumbled(nth: number, time: number, places: Places): Piece | null {
  const isOfLanding = nth % 4 === 3;
  const lasts = between(nth + 200, 0.7, isOfLanding ? 1 : 1.5);
  const age = time - (isOfLanding ? lands : strike);
  if (age <= 0 || age > lasts) return null;
  const { medal, trophy } = places;
  const { x, y, angle, speed } = isOfLanding ? fromMarble(nth, places) : fromRim(nth, places);
  const slowed = (1 - Math.exp(-age * 2.6)) / 2.6;
  const falls = y + Math.sin(angle) * speed * slowed + medal * 0.75 * age * age;
  if (isOfLanding && falls > trophy.y + medal * 0.1) return null;
  const winks = 0.55 + 0.45 * Math.sin(age * between(nth + 700, 14, 26));
  return {
    box: pieceOf(CRUMBS, nth),
    x: x + Math.cos(angle) * speed * slowed,
    y: falls,
    large: medal * between(nth + 400, 0.012, 0.034),
    flat: 1,
    long: 1 + 2.4 * Math.exp(-age * 9),
    turn: chance(nth + 500) * ROUND + age * between(nth + 600, -9, 9),
    seen: (1 - part(age, lasts - 0.3, lasts)) * winks
  };
}

interface Throw {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly speed: number;
}
const fromMarble = (nth: number, { medal, trophy }: Places): Throw => ({
  x: trophy.x + (chance(nth + 7) - 0.5) * trophy.side * 0.6,
  y: trophy.y,
  angle: -Math.PI * between(nth, 0.06, 0.94),
  speed: medal * between(nth + 300, 0.5, 1.5)
});
function fromRim(nth: number, { medal, struck }: Places): Throw {
  const [angle, rim] = [chance(nth) * ROUND, medal * struck.size * 0.52];
  return { x: struck.x + Math.cos(angle) * rim, y: struck.y + Math.sin(angle) * rim, angle, speed: medal * between(nth + 300, 0.5, 3.6) };
}

const LAUREL = 26;
/** Leaves of a laurel come down over the window while the words stand. */
function falling(nth: number, time: number, { medal, wide, high }: Places): Piece | null {
  const age = time - 2.15 - 1.5 * (nth / LAUREL);
  if (age <= 0) return null;
  const swings = Math.sin(age * between(nth + 810, 1.7, 2.8) + chance(nth) * ROUND);
  return {
    box: pieceOf(LEAVES, nth),
    x: wide * ((nth * 0.618) % 1) + swings * medal * 0.1,
    y: -medal * 0.12 + high * between(nth + 800, 0.2, 0.34) * age,
    large: medal * between(nth + 820, 0.07, 0.125),
    // Seen from the side it is narrow.
    flat: 0.35 + 0.65 * Math.abs(Math.cos(age * between(nth + 830, 1.6, 3) + chance(nth + 3) * 3)),
    long: 1,
    turn: chance(nth + 840) * ROUND + 0.8 * swings,
    seen: 0.95 * (1 - part(time, 4.45, end))
  };
}

const KINDS = [[flowing, FLOWING], [thrown, THROWN], [crumbled, CRUMBLED], [falling, LAUREL]] as const;

/** All that is in the air at a moment. */
export function* piecesAt(time: number, places: Places): Generator<Piece> {
  for (const [fly, count] of KINDS) {
    for (let nth = 0; nth < count; nth++) {
      const piece = fly(nth, time, places);
      if (piece !== null && piece.seen > 0) yield piece;
    }
  }
}
