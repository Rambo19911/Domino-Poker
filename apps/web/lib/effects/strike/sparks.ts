import { chance, part } from "../../parcels/curves";
import { mix, MOMENTS, soft } from "./moments";
import { FIRE, HOT, type Pieces, type Tone } from "./pieces";
import { SHEET } from "./sheet";
import type { Stage } from "./stage";

/** What the blow and the landing throw about: tongues of gold, sparks, and the glowing dust that stays in the air. Lengths are in sides of the crest, times in seconds. */

const { strike, step, lands } = MOMENTS;
const ROUND = 2 * Math.PI;

/** How far something gets in a time with the air in its way, begun with the speed 1. */
const flown = (time: number, drag: number): number => (1 - Math.exp(-drag * time)) / drag;

/** Many of a kind, each with chances of its own. */
const many = <One>(count: number, kind: number, make: (dice: (nth: number) => number, nth: number) => One): readonly One[] =>
  Array.from({ length: count }, (_, nth) => make((throwNth) => chance(nth * 7.3 + kind * 101 + throwNth * 13.7), nth));

const TONGUES = 17;
const tongues = Array.from({ length: TONGUES }, (_, nth) => ({
  angle: (ROUND * (nth + 0.6 * chance(nth * 3))) / TONGUES,
  splash: SHEET.splashes[nth % SHEET.splashes.length]!,
  size: mix(0.34, 0.62, chance(nth * 5)),
  speed: mix(0.55, 1.7, chance(nth * 7)),
  late: 0.03 * chance(nth * 11),
  isTurnedOver: chance(nth * 13) <= 0.5
}));

const strikes = many(620, 1, (dice) => ({
  angle: dice(1) * ROUND,
  speed: 0.5 + 3.6 * dice(2) ** 1.7,
  drag: 2.2 + 2.6 * dice(3),
  lasts: 0.28 + 1.05 * dice(4) ** 1.5,
  wide: 0.013 + 0.022 * dice(5) ** 2,
  from: 0.1 + 0.34 * dice(6),
  // Most go with the shield, the others with the parts that are struck after it.
  late: dice(7) < 0.6 ? 0 : step * Math.ceil(dice(8) * 3),
  /** Some fly past the eye. */
  near: dice(9) > 0.94 ? 2.6 : 1
}));

const skids = many(300, 2, (dice) => ({
  angle: dice(1) * ROUND,
  speed: 0.9 + 2.9 * dice(2) ** 1.5,
  drag: 2.6 + 2 * dice(3),
  lasts: 0.3 + 0.8 * dice(4) ** 1.4,
  wide: 0.011 + 0.016 * dice(5) ** 2,
  up: 0.25 + 1.5 * dice(6) ** 2
}));

const embers = many(110, 3, (dice) => ({
  across: 0.9 * (dice(1) * 2 - 1),
  born: strike + 0.1 + 2.1 * dice(2),
  lasts: 0.9 + 1.4 * dice(3),
  up: 0.15 + 0.35 * dice(4),
  sway: dice(5) * ROUND,
  wide: 0.01 + 0.016 * dice(6) ** 2,
  high: dice(7)
}));

const breath = many(120, 4, (dice) => ({ angle: dice(1) * ROUND, far: 0.6 + 0.9 * dice(2), born: strike - 0.42 + 0.2 * dice(3), wide: 0.006 + 0.008 * dice(4) }));

const EMBER: Tone = [1, 0.66, 0.26];
const BREATH: Tone = [1, 0.8, 0.45];

/** Just before the blow light is drawn in from all sides. */
export function drawBreath(pieces: Pieces, { crest: { x, y, side } }: Stage, time: number): void {
  if (time >= strike) return;
  for (const { angle, far, born, wide } of breath) {
    const way = part(time, born, born + 0.22);
    if (way <= 0 || way >= 1) continue;
    const [out, long] = [side * far * (1 - way * way * 0.72), side * 0.16 * way];
    const [across, down] = [Math.cos(angle), Math.sin(angle)];
    pieces.streak(x + across * out, y + down * out, -across * long, -down * long, side * wide, BREATH, 0.8 * Math.sin(Math.PI * way));
  }
}

/** The middle of the blow. */
const middleOf = ({ crest: { y, side } }: Stage): number => y - 0.04 * side;

/** Tongues of liquid gold that leap out from under the crest. */
export function drawTongues(pieces: Pieces, stage: Stage, time: number): void {
  const { x, side } = stage.crest;
  for (const { angle, splash, size, speed, late, isTurnedOver } of tongues) {
    const age = time - strike - late;
    if (age <= 0 || age > 0.46) continue;
    const [, , width, height] = splash;
    const out = side * (0.4 + speed * flown(age, 4.6));
    const scale = (side * size * (0.35 + 0.65 * soft(age, 0, 0.1)) * (1 - 0.45 * soft(age, 0.18, 0.46))) / width;
    const long = 1 + 0.5 * Math.exp(-age * 14);
    pieces.thing(splash, x + Math.cos(angle) * out * 0.92, middleOf(stage) + Math.sin(angle) * out + 2.2 * side * age * age, width * scale * long, height * scale * (isTurnedOver ? -1 : 1), {
      turn: angle,
      heat: 1 - 0.6 * soft(age, 0.1, 0.5),
      seen: soft(age, 0, 0.025) * (1 - soft(age, 0.24, 0.46))
    });
  }
}

/** The sparks of the blow, in all directions. */
export function drawStrikes(pieces: Pieces, stage: Stage, time: number): void {
  const { x, side } = stage.crest;
  for (const { angle, speed, drag, lasts, wide, from, late, near } of strikes) {
    const age = time - strike - late;
    if (age <= 0 || age > lasts) continue;
    const [across, down, go] = [Math.cos(angle), 0.92 * Math.sin(angle), speed * near * side];
    const out = from * side + go * flown(age, drag);
    const long = go * (flown(age, drag) - flown(Math.max(0, age - 0.046), drag));
    const left = 1 - age / lasts;
    pieces.streak(
      x + across * out,
      middleOf(stage) + down * out + 1.35 * side * age * age,
      across * long,
      down * long + 1.35 * side * 0.068 * age,
      side * wide * near * (0.5 + 0.5 * left),
      left > 0.55 ? HOT : [1, 0.52 + 0.5 * (left - 0.1), 0.18],
      Math.min(1, left * 2.2)
    );
  }
}

/** The sparks of the landing: low over the marble, and off its edge. */
export function drawSkids(pieces: Pieces, { crest: { side }, marble }: Stage, time: number): void {
  const age = time - lands;
  if (age <= 0) return;
  for (const { angle, speed, drag, lasts, wide, up } of skids) {
    if (age > lasts) continue;
    const [across, down, go] = [Math.cos(angle), (Math.sin(angle) * marble.high * 1.6) / marble.wide, speed * side];
    const high = (at: number): number => side * at * (up - 2.4 * at);
    const [far, before] = [go * flown(age, drag), go * flown(Math.max(0, age - 0.034), drag)];
    // One that has come down on the marble goes out there; beside it, it falls on.
    if (high(age) < 0 && Math.abs(across * far) < marble.wide) continue;
    const left = 1 - age / lasts;
    pieces.streak(
      marble.x + across * (0.16 * marble.wide + far),
      marble.y + down * (0.16 * marble.wide + far) - high(age),
      across * (far - before),
      down * (far - before) - high(age) + high(age - 0.034),
      side * wide,
      left > 0.5 ? HOT : FIRE,
      Math.min(1, left * 2)
    );
  }
}

/** Glowing dust that rises slowly round the crest. */
export function drawEmbers(pieces: Pieces, { crest: { x, y, side }, top }: Stage, time: number): void {
  for (const { across, born, lasts, up, sway, wide, high } of embers) {
    const age = time - born;
    const way = age / lasts;
    if (way <= 0 || way >= 1) continue;
    const seen = 0.75 * Math.sin(Math.PI * way) * (0.7 + 0.3 * Math.sin(time * 17 + sway));
    pieces.shine(x + side * (across + 0.05 * Math.sin(sway + time * 2.1)), mix(top, y + 0.5 * side, high) - side * up * age, side * wide * (1 - 0.4 * way), EMBER, seen);
  }
}

/** The white light of the blow and of the landing. */
export function drawFlash(pieces: Pieces, { crest: { x, y, side }, foot }: Stage, time: number, seen: number): void {
  if (seen > 0.01) pieces.shine(x, time < lands ? y : foot, side * 1.9, [1, 0.9, 0.7], seen);
}
