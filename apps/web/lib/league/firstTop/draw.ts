import { since, soft } from "../../effects/strike/moments";
import { chance, part } from "../../parcels/curves";
import type { Pen } from "../../slam/particles";
import { flashAt, medalAt, MOMENTS, type Places, type Spot } from "./moments";
import { piecesAt, type Piece } from "./pieces";

/** The light and what flies in the scene of the first time on the highest level, on two canvases: one behind the things, one before them. */

const { strike, lands, emblem } = MOMENTS;
const ROUND = 2 * Math.PI;

const WARM = "255 190 92";
const BRIGHT = "255 226 170";
const HEART = "255 246 224";
const WHITE = "255 252 240";
/** Weaker than this nobody sees it. */
const UNSEEN = 0.004;

/** The things that throw light: the medal where it is now, and the middle of the trophy. */
interface Lit {
  readonly medal: Spot & { readonly side: number };
  readonly trophy: Spot & { readonly side: number };
}

/** Behind the things. */
export function drawBehind(pen: Pen, time: number, places: Places): void {
  const lit = litAt(time, places);
  const { medal, trophy } = lit;
  pen.clearRect(0, 0, places.wide, places.high);
  pen.save();
  pen.globalCompositeOperation = "lighter";
  glow(pen, medal, medal.side * 1.25, WARM, heatOf(time));
  beams(pen, medal, medal.side * 1.9, since(time, strike, 0.8) + 0.5 * soft(time, 1.1, 2), time);
  glow(pen, trophy, trophy.side * 0.95, WARM, 0.42 * soft(time, lands - 0.1, lands + 0.1) + 0.6 * since(time, lands, 0.3));
  beams(pen, trophy, trophy.side * 1.5, 0.55 * soft(time, lands, lands + 0.3) + 0.6 * since(time, lands, 0.4), -time);
  push(pen, medal, time - strike);
  pen.restore();
  const { lies, stand } = places;
  shade(pen, { x: lies.x, y: stand.y + stand.high * 0.52 }, places.medal * 0.42, soft(time, lands - 0.45, lands - 0.16));
  shade(pen, places.trophy, trophy.side * 0.5, soft(time, lands - 0.3, lands));
}

function litAt(time: number, places: Places): Lit {
  const { x, y, size } = medalAt(time, places);
  const { trophy } = places;
  return { medal: { x, y, side: places.medal * size }, trophy: { x: trophy.x, y: trophy.y - trophy.side * 0.46, side: trophy.side } };
}

/** The gold grows hot until it is struck, and cools. */
const heatOf = (time: number): number => (time < strike ? 0.55 * soft(time, 0, strike) : 0) + 1.1 * since(time, strike, 0.5) + 0.3 * soft(time, 1, 1.6);

/** Before them: `sheet` has the pieces that fly. */
export function drawBefore(pen: Pen, time: number, places: Places, sheet: CanvasImageSource): void {
  pen.clearRect(0, 0, places.wide, places.high);
  for (const piece of piecesAt(time, places)) put(pen, sheet, piece);
  const { medal, trophy } = litAt(time, places);
  pen.save();
  pen.globalCompositeOperation = "lighter";
  for (const [nth, [x, y]] of STONES.entries()) glint(pen, { x: medal.x + x * medal.side, y: medal.y + y * medal.side }, medal.side * 0.15, wink(time, strike + 0.44 + 0.08 * nth));
  glint(pen, medal, medal.side * 0.34, wink(time, strike + 1.22) + 0.9 * wink(time, emblem + 0.55));
  glint(pen, { x: trophy.x - trophy.side * 0.1, y: trophy.y - trophy.side * 0.34 }, trophy.side * 0.2, wink(time, lands + 0.28));
  glow(pen, time < lands ? medal : places.trophy, Math.hypot(places.wide, places.high) * 0.62, BRIGHT, flashAt(time));
  pen.restore();
}

/** The eight stones in the rim of the medal, from its middle, in its widths; the uppermost first. */
const STONES = Array.from({ length: 8 }, (_, nth): readonly [number, number] => [0.423 * Math.sin((nth / 8) * ROUND), -0.423 * Math.cos((nth / 8) * ROUND)]);
/** A stone catches the light for a moment. */
const wink = (time: number, at: number): number => since(time, at, 0.16) * part(time, at - 0.05, at + 0.02);

function put(pen: Pen, sheet: CanvasImageSource, { box: [left, top, wide, high], x, y, large, flat, long, turn, seen }: Piece): void {
  const by = large / Math.max(wide, high);
  pen.save();
  pen.globalAlpha = seen;
  pen.translate(x, y);
  pen.rotate(turn);
  pen.scale(by * flat, by * long);
  pen.drawImage(sheet, left, top, wide, high, -wide / 2, -high / 2, wide, high);
  pen.restore();
}

// ---- light ----

/** Where a light is how strong, from its middle to its edge. */
type Fall = readonly (readonly [at: number, strong: number])[];
const SOFT: Fall = [[0, 1], [0.18, 0.62], [0.42, 0.24], [0.72, 0.06], [1, 0]];
const RAY: Fall = [[0, 0.095], [0.5, 0.028], [1, 0]];
const WAVE: Fall = [[0, 0], [0.5, 0.1], [0.82, 0.42], [0.93, 1], [1, 0]];
const SHADE: Fall = [[0, 0.75], [0.6, 0.38], [1, 0]];

function lightOf(pen: Pen, { x, y }: Spot, [from, to]: readonly [number, number], tone: string, fall: Fall, power: number): CanvasGradient {
  const light = pen.createRadialGradient(x, y, from, x, y, to);
  for (const [at, strong] of fall) light.addColorStop(at, `rgb(${tone} / ${Math.min(1, strong * power)})`);
  return light;
}

function glow(pen: Pen, middle: Spot, far: number, tone: string, power: number): void {
  if (power <= UNSEEN) return;
  pen.fillStyle = lightOf(pen, middle, [0, far], tone, SOFT, power);
  pen.fillRect(middle.x - far, middle.y - far, 2 * far, 2 * far);
}

/** Four fans over one another: a beam has no edge. */
const FANS = [1.5, 1.15, 0.8, 0.45] as const;
const BEAMS = 26;
/** They stand behind a thing and turn slowly, every other one the other way. */
function beams(pen: Pen, middle: Spot, far: number, power: number, time: number): void {
  if (power <= UNSEEN) return;
  pen.fillStyle = lightOf(pen, middle, [far * 0.12, far], WARM, RAY, power);
  for (const fan of FANS) {
    pen.beginPath();
    for (let nth = 0; nth < BEAMS; nth++) {
      const angle = (nth / BEAMS) * ROUND + chance(nth + 30) * 0.16 + time * (nth % 2 === 1 ? 0.1 : -0.07);
      const half = fan * (0.018 + 0.057 * chance(nth + 40)) * (0.75 + 0.25 * Math.sin(time * 2 + nth));
      pen.moveTo(middle.x, middle.y);
      for (const side of [angle - half, angle + half]) pen.lineTo(middle.x + far * Math.cos(side), middle.y + far * Math.sin(side));
      pen.closePath();
    }
    pen.fill();
  }
}

const PUSHES = 0.8;
/** The push of the blow through the air: a ring of light, sharp in front and long behind. */
function push(pen: Pen, { side, ...middle }: Lit["medal"], age: number): void {
  if (age <= 0 || age >= PUSHES) return;
  const left = 1 - age / PUSHES;
  const far = side * (0.5 + 2.6 * (1 - left ** 2));
  pen.fillStyle = lightOf(pen, middle, [far * 0.55, far], WARM, WAVE, 0.42 * left ** 1.6);
  pen.beginPath();
  pen.arc(middle.x, middle.y, far, 0, ROUND);
  pen.fill();
}

/** Four long thin points, four short ones, and a small heart. */
const POINTS = [1, 0.035, 0.62, 0.035, 1, 0.035, 0.62, 0.035] as const;
function glint(pen: Pen, middle: Spot, far: number, power: number): void {
  if (power <= 0.02) return;
  glow(pen, middle, far * 0.55, HEART, power * 0.8);
  pen.fillStyle = `rgb(${WHITE} / ${Math.min(1, power)})`;
  pen.beginPath();
  for (const [nth, point] of POINTS.entries()) {
    const angle = (nth / POINTS.length) * ROUND;
    pen.lineTo(middle.x + far * point * power * Math.sin(angle), middle.y - far * point * power * Math.cos(angle));
  }
  pen.closePath();
  pen.fill();
}

/** The soft shadow on the marble of what comes down. `near`: 1 when it lies. */
function shade(pen: Pen, { x, y }: Spot, side: number, near: number): void {
  if (near <= 0) return;
  const far = side * (1.35 - 0.35 * near);
  pen.save();
  pen.translate(x, y);
  pen.scale(1, 0.16);
  pen.fillStyle = lightOf(pen, { x: 0, y: 0 }, [0, far], "0 0 0", SHADE, near);
  pen.beginPath();
  pen.arc(0, 0, far, 0, ROUND);
  pen.fill();
  pen.restore();
}
