import { chance, clamp, part } from "../../parcels/curves";
import type { Point } from "../coinFlight";
import { mix, soft } from "./moments";
import { FIRE, type Pieces, type Tone } from "./pieces";
import { SHEET } from "./sheet";
import { kettleOf, type Stage } from "./stage";

/** The coins that leave the purse: in a wide turn round the crest's place, softer and softer, and into the melt. */

export const COINS = 190;

export interface Coin {
  /** When, and for how long. */
  readonly leaves: number;
  readonly lasts: number;
  /** Its way: where in its turn it begins, how far out it goes, to which side, how high. */
  readonly from: number;
  readonly wide: number;
  readonly side: number;
  readonly high: number;
  readonly spin: number;
  readonly size: number;
  readonly lean: number;
}

const between = (nth: number, from: number, to: number): number => mix(from, to, chance(nth));

export function coinsOf(count: number): readonly Coin[] {
  return Array.from({ length: count }, (_, nth) => {
    const way = nth / count;
    return {
      leaves: 0.8 * way ** 0.86 + 0.02 * chance(nth * 3),
      lasts: mix(0.6, 0.5, way) + 0.06 * chance(nth * 5),
      from: chance(nth * 7) * 2 * Math.PI,
      wide: between(nth * 11, 0.35, 1),
      side: between(nth * 13, -1, 1),
      high: between(nth * 17, 0.2, 1),
      spin: between(nth * 19, 1.6, 4),
      size: between(nth * 23, 0.82, 1.22),
      lean: between(nth * 29, -0.5, 0.5)
    };
  });
}

const cubic = (a: number, b: number, c: number, d: number, way: number): number => {
  const left = 1 - way;
  return left ** 3 * a + 3 * left * left * way * b + 3 * left * way * way * c + way ** 3 * d;
};

/** Where a coin is after the part `way` of its way. `near`: 1 in front of the crest, -1 behind it. */
export function placeOfCoin(coin: Coin, way: number, purse: Point, kettle: Point, side: number): Point & { readonly near: number } {
  const [along, turned] = [way ** 1.15, coin.from + 4.6 * way];
  const out = side * (0.3 + 0.75 * coin.wide) * Math.sin(Math.PI * way ** 0.8) * (1 - way * 0.35);
  return {
    x: cubic(purse.x, mix(purse.x, kettle.x, 0.15) + coin.side * side * 0.8, kettle.x + coin.side * side * 0.3, kettle.x, along) + out * Math.cos(turned),
    y: cubic(purse.y, purse.y - side * (0.5 + 0.6 * coin.high), kettle.y - side * 0.1 * coin.high, kettle.y, along) + out * 0.4 * Math.sin(turned),
    near: Math.sin(turned) * Math.sin(Math.PI * way)
  };
}

export const wayOfCoin = ({ leaves, lasts }: Coin, time: number): number => (time - leaves) / lasts;

const GLEAM: Tone = [1, 0.78, 0.36];
/** In the pictures of the melting coin it takes this part of the width, and its middle lies so much over that of the picture. */
const IN_STEP = { width: 1 / 1.18, over: 0.18 };

/** The coins that are in the air, those in front of the crest or those behind it. */
export function drawCoins(pieces: Pieces, coins: readonly Coin[], stage: Stage, time: number, isInFront: boolean): void {
  const { purse, crest } = stage;
  const kettle = kettleOf(stage);
  for (const coin of coins) {
    const way = wayOfCoin(coin, time);
    if (way <= 0 || way >= 1.02) continue;
    const at = placeOfCoin(coin, way, purse, kettle, crest.side);
    if (at.near > 0 !== isInFront) continue;
    const before = placeOfCoin(coin, Math.max(0, way - 0.05), purse, kettle, crest.side);
    const wide = crest.side * 0.118 * coin.size * (1 + 0.42 * at.near) * Math.min(1, 0.5 + 4 * way);
    drawCoin(pieces, coin, way, at, { x: at.x - before.x, y: at.y - before.y }, wide);
  }
}

function drawCoin(pieces: Pieces, coin: Coin, way: number, { x, y }: Point, moved: Point, wide: number): void {
  const heat = soft(way, 0.4, 0.95);
  pieces.shine(x, y, wide * (0.9 + heat), FIRE, (0.14 + 0.3 * heat) * (1 - soft(way, 0.62, 0.9)));
  if (way < 0.5) drawWhole(pieces, coin, way, x, y, wide, heat);
  if (way > 0.44) drawMelting(pieces, coin, way, x, y, wide, heat, moved);
  if (way < 0.55) pieces.streak(x, y, moved.x * 1.7, moved.y * 1.7, wide * 0.55, GLEAM, 0.3 * soft(way, 0, 0.1));
}

/** It turns as it flies. */
function drawWhole(pieces: Pieces, { from, spin, lean }: Coin, way: number, x: number, y: number, wide: number, heat: number): void {
  const { turns } = SHEET;
  const turned = ((from + spin * way * 2) % 1) * turns.length;
  const nth = Math.floor(turned);
  const side = wide * 1.17;
  pieces.thing(turns[nth]!, x, y, side, side, { turn: lean, next: turns[(nth + 1) % turns.length]!, going: turned - nth, heat: heat * 0.6, seen: 1 - soft(way, 0.46, 0.5) });
}

/** It goes soft, and drips; what drips hangs behind it. */
function drawMelting(pieces: Pieces, { lean }: Coin, way: number, x: number, y: number, wide: number, heat: number, moved: Point): void {
  const { steps } = SHEET;
  const [, , width, height] = steps[0]!;
  const step = part(way, 0.46, 0.92) * (steps.length - 1);
  const nth = Math.min(steps.length - 2, Math.floor(step));
  const high = ((wide / IN_STEP.width) * height) / width;
  const turn = lean * (1 - heat) - 0.5 * Math.max(-1, Math.min(1, (moved.x / wide) * 0.5));
  const down = high * IN_STEP.over;
  pieces.thing(steps[nth]!, x - Math.sin(turn) * down, y + Math.cos(turn) * down, wide / IN_STEP.width, high, {
    turn,
    next: steps[nth + 1]!,
    going: clamp((step - nth) * 2.2 - 0.6),
    heat: heat * 0.75,
    seen: soft(way, 0.44, 0.49) * (1 - soft(way, 0.95, 1.02))
  });
}
