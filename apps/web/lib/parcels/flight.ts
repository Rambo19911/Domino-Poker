import { COIN_AFTER_MS, COIN_FLIES_MS } from "./course";
import { chance, part } from "./curves";
import { mouthOf, type Point, type Stage } from "./stage";
import { WRAPPINGS } from "./wrappings";
import type { ParcelKind } from "./parcelKind";

/** What flies out of an open parcel. Every way is worked out when the lid jumps, and only read afterwards. */

/** Units in a second squared. */
const GRAVITY = 1_500;
/** The pictures of a coin's whole turn. */
export const COIN_TURNS = 24;
/** The radius of a coin as it comes into the purse. */
const IN_PURSE = 10;

export interface Coin {
  readonly nth: number;
  readonly from: Point;
  /** Units in a second. */
  readonly vx: number;
  readonly vy: number;
  /** Where it comes to lie. */
  readonly ground: number;
  /** It comes out this much after the first, in milliseconds. */
  readonly late: number;
  readonly spin: number;
  readonly turn: number;
  readonly radius: number;
}

export interface CoinPlace extends Point {
  /** Which of its pictures it shows; any number, for they go round. */
  readonly turn: number;
}

/** A greater one throws higher, and on a phone's small stage nothing flies out of the window. */
const strength = (kind: ParcelKind, size: number): number => Math.sqrt(size / (WRAPPINGS[kind].middle ?? 190));

export function throwCoins(kind: ParcelKind, stage: Stage): readonly Coin[] {
  const { coins, reach, middle } = WRAPPINGS[kind];
  const from = mouthOf(kind, stage);
  const small = middle === undefined;
  const rise = (620 + 260 * reach) * strength(kind, stage.size) * (small ? 0.72 : 1);
  return Array.from({ length: coins }, (_, nth) => {
    const angle = (chance(nth * 3) - 0.5) * (small ? 1 : 1.25);
    const speed = rise * (0.62 + 0.38 * chance(nth * 7));
    return {
      nth,
      from,
      vx: Math.sin(angle) * speed * 0.62,
      vy: -Math.cos(angle) * speed,
      ground: from.y + (chance(nth * 5) - 0.35) * stage.size * 0.16,
      late: (nth / coins) * (small ? 130 : 320),
      spin: 9 + 14 * chance(nth * 11),
      turn: chance(nth * 13) * COIN_TURNS,
      radius: stage.coin * (0.85 + 0.35 * chance(nth * 17))
    };
  });
}

/** Where a coin is `ms` after the lid jumped: up, down onto its place, one small bounce, and then it lies. Null while it is still inside. */
export function coinAt({ nth, from, vx, vy, ground, late, spin, turn }: Coin, ms: number): CoinPlace | null {
  const t = (ms - late) / 1000;
  if (t <= 0) return null;
  const falls = (-vy + Math.sqrt(vy ** 2 + 2 * GRAVITY * (ground - from.y))) / GRAVITY;
  const turned = (seconds: number): number => turn + seconds * spin * 3.4;
  if (t < falls) return { x: from.x + vx * t, y: from.y + vy * t + (GRAVITY * t * t) / 2, turn: turned(t) };
  const bounce = 0.24 + 0.08 * chance(nth);
  const since = Math.min(t - falls, bounce);
  const way = since / bounce;
  return { x: from.x + vx * (falls + 0.42 * since), y: ground - 96 * way * (1 - way), turn: turned(falls + since * 0.6) };
}

export interface FlyingCoin extends CoinPlace {
  readonly radius: number;
}

/** A coin on its way from where it lay into the purse, `ms` after the first one started. Null once it is in. */
export function coinHome({ nth, radius }: Coin, lay: CoinPlace, ms: number, kind: ParcelKind, { purse, arc }: Stage): FlyingCoin | null {
  const way = part(ms, nth * COIN_AFTER_MS, nth * COIN_AFTER_MS + COIN_FLIES_MS);
  if (way >= 1) return null;
  const e = way * way * (2.2 - 1.2 * way);
  const high = 90 * chance(nth);
  const over: Point = {
    x: (lay.x + purse.x) / 2 + 60 * (chance(nth * 3) - 0.5),
    y: WRAPPINGS[kind].middle === undefined ? (lay.y + purse.y) / 2 - 60 - high : Math.min(lay.y, purse.y) - (170 + high) * arc
  };
  const between = (from: number, by: number, to: number): number => (1 - e) ** 2 * from + 2 * e * (1 - e) * by + e * e * to;
  return { x: between(lay.x, over.x, purse.x), y: between(lay.y, over.y, purse.y), turn: lay.turn + way * 34, radius: radius + (IN_PURSE - radius) * e };
}

/** How many of so many coins are in the purse `ms` after the first one started. */
export const coinsHome = (coins: number, ms: number): number => Math.max(0, Math.min(coins, Math.floor((ms - COIN_FLIES_MS) / COIN_AFTER_MS) + 1));

export interface Speck {
  readonly nth: number;
  readonly from: Point;
  readonly angle: number;
  readonly speed: number;
  /** In milliseconds. */
  readonly life: number;
  readonly size: number;
  readonly color: string;
}

export function throwSpecks(kind: ParcelKind, stage: Stage): readonly Speck[] {
  const { specks, reach, speckColors } = WRAPPINGS[kind];
  const from = mouthOf(kind, stage);
  return Array.from({ length: specks }, (_, nth) => ({
    nth,
    from,
    angle: (chance(nth * 2 + 1) - 0.5) * 2.5,
    speed: (130 + 520 * chance(nth * 5 + 2)) * reach * strength(kind, stage.size),
    life: 600 + 1300 * chance(nth * 7 + 3),
    size: 2.5 + 6 * chance(nth * 9 + 4),
    color: speckColors[nth % speckColors.length]!
  }));
}

/** Where a speck is and how bright, 0 to 1; null once it has burnt out. */
export function speckAt({ from, angle, speed, life }: Speck, ms: number): (Point & { readonly seen: number }) | null {
  const way = ms / life;
  if (way >= 1) return null;
  const t = ms / 1000;
  const far = (speed * (1 - Math.exp(-2.6 * t))) / 2.6;
  return { x: from.x + Math.sin(angle) * far * 1.25, y: from.y - Math.cos(angle) * far * 1.35 + 60 * t * t, seen: (1 - way) ** 1.4 };
}
