import { chance, clamp } from "../../parcels/curves";
import type { Point } from "../coinFlight";
import { placeOfCoin, wayOfCoin, type Coin } from "./coins";
import { filledAt, mix, MOMENTS, soft } from "./moments";
import { Rows } from "./rows";
import { kettleOf, type Stage } from "./stage";

/**
 * What is liquid, as round drops that are added up on the card: near ones run into one another. Each has a place, two radiuses,
 * how thick it is, how hot, and how much it runs as a stream does.
 */
export const DROP = [4, 4] as const;
export const MOST_DROPS = 500;

const { flows } = MOMENTS;

function drop(rows: Rows, x: number, y: number, wide: number, high: number, thick: number, heat: number, runs: number): void {
  const { data } = rows;
  const at = rows.next();
  data[at] = x;
  data[at + 1] = y;
  data[at + 2] = wide;
  data[at + 3] = high;
  data[at + 4] = thick;
  data[at + 5] = heat;
  data[at + 6] = runs;
}

/** How high the gold stands in the outline, in pixels of the page. */
export const levelOf = ({ top, foot, crest: { side } }: Stage, time: number): number => mix(foot + 0.02 * side, top - 0.04 * side, filledAt(time));

export function drawLiquid(rows: Rows, coins: readonly Coin[], stage: Stage, time: number): void {
  const kettle = kettleOf(stage);
  meltingCoins(rows, coins, stage, kettle, time);
  bath(rows, stage.crest.side, kettle, time);
  stream(rows, stage, kettle, time);
  splashes(rows, stage, kettle, time);
}

/** A coin that arrives becomes a drop, and is gone in the bath. */
function meltingCoins(rows: Rows, coins: readonly Coin[], { purse, crest: { side } }: Stage, kettle: Point, time: number): void {
  for (const coin of coins) {
    const way = wayOfCoin(coin, time);
    if (way < 0.88 || way > 1.12) continue;
    const { x, y } = placeOfCoin(coin, Math.min(way, 1), purse, kettle, side);
    const radius = side * 0.062 * coin.size * soft(way, 0.88, 0.98) * (1 - soft(way, 1.02, 1.12));
    drop(rows, x, y, radius, radius * 1.2, 1.5, 0.8, 0);
  }
}

/** The gold that hangs over the crest, and heaves. */
function bath(rows: Rows, side: number, kettle: Point, time: number): void {
  const full = soft(time, 0.42, 0.86) * (1 - soft(time, 1.16, 1.36));
  if (full <= 0.01) return;
  for (let nth = 0; nth < 11; nth += 1) {
    const angle = nth * 2.4 + time * (2.6 + (nth % 3));
    const out = (side * 0.085 * full * (nth % 4)) / 3.2;
    const size = side * (0.105 + 0.035 * chance(nth)) * full ** 0.6;
    const [x, y] = [kettle.x + out * 1.7 * Math.cos(angle), kettle.y + out * 0.8 * Math.sin(angle * 1.3) + side * 0.012 * Math.sin(time * 9 + nth)];
    drop(rows, x, y, size * 1.12, size * 0.92, 0.36, 0.55 + 0.25 * Math.sin(nth + time * 6), 0);
  }
}

/** Beads that fall one behind another, longer and longer, and tear into drops at the end. */
function stream(rows: Rows, stage: Stage, kettle: Point, time: number): void {
  const { side } = stage.crest;
  const low = levelOf(stage, time);
  for (let nth = 0; nth < 74; nth += 1) {
    const age = time - flows + 0.02 - nth * 0.0108;
    if (age <= 0 || age > 0.42) continue;
    const y = kettle.y + side * (0.55 * age + 4.6 * age * age);
    if (y > low + side * 0.05) continue;
    const radius = side * (0.056 - 0.016 * clamp(age * 4)) * (1 - 0.8 * soft(nth, 60, 74));
    drop(rows, kettle.x + side * 0.01 * Math.sin(nth * 0.33 + time * 3), y, radius, Math.max(radius * 1.1, side * (0.02 + 0.105 * age) * 1.25), 0.92, 1, 1);
  }
}

/** What leaps up where the stream meets the gold in the outline. */
function splashes(rows: Rows, stage: Stage, kettle: Point, time: number): void {
  const { x: middle, side } = stage.crest;
  const low = levelOf(stage, time);
  for (let nth = 0; nth < 26; nth += 1) {
    const age = time - flows - 0.14 - nth * 0.027;
    if (age < 0 || age > 0.34) continue;
    const x = kettle.x + side * mix(-0.75, 0.75, chance(nth * 3)) * age;
    if (Math.abs(x - middle) >= side * 0.5) continue;
    const radius = side * mix(0.012, 0.026, chance(nth * 7));
    drop(rows, x, low - side * (mix(0.7, 1.5, chance(nth * 5)) * age - 3.6 * age * age), radius, radius * 1.15, 1.9, 1, 0);
  }
}
