import type { Pen } from "../slam/particles";
import { chance } from "./curves";

/** The soft pictures the light is made of. Each is drawn once for a colour (`#rrggbb`), and only moved afterwards. */

const spots = new Map<string, HTMLCanvasElement>();
const rays = new Map<string, HTMLCanvasElement>();
const SPOT = 128;
const RAYS = 512;

function kept(held: Map<string, HTMLCanvasElement>, color: string, side: number, paint: (pen: Pen) => void): HTMLCanvasElement {
  const known = held.get(color);
  if (known !== undefined) return known;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const pen = canvas.getContext("2d");
  if (pen !== null) paint(pen);
  held.set(color, canvas);
  return canvas;
}

const spotOf = (color: string): HTMLCanvasElement =>
  kept(spots, color, SPOT, (pen) => {
    const middle = SPOT / 2;
    const light = pen.createRadialGradient(middle, middle, 0, middle, middle, middle);
    light.addColorStop(0, color);
    light.addColorStop(0.25, `${color}99`);
    light.addColorStop(0.6, `${color}26`);
    light.addColorStop(1, `${color}00`);
    pen.fillStyle = light;
    pen.fillRect(0, 0, SPOT, SPOT);
  });

/** Fifteen rays that spread upwards from the middle of the lower edge. */
const raysOf = (color: string): HTMLCanvasElement =>
  kept(rays, color, RAYS, (pen) => {
    pen.filter = "blur(9px)";
    const light = pen.createRadialGradient(256, 500, 10, 256, 500, 470);
    light.addColorStop(0, `${color}d0`);
    light.addColorStop(0.5, `${color}50`);
    light.addColorStop(1, `${color}00`);
    pen.fillStyle = light;
    for (let nth = 0; nth < 15; nth++) {
      const angle = ((nth - 7) / 7) * 0.44;
      const half = 0.014 + 0.035 * chance(nth * 3 + 1);
      pen.beginPath();
      pen.moveTo(256, RAYS);
      for (const side of [angle - half, angle + half]) pen.lineTo(256 + 520 * Math.sin(side), RAYS - 520 * Math.cos(side));
      pen.fill();
    }
  });

/** Has every picture of the light at hand before it is needed. */
export function warmLights(light: string, specks: readonly string[]): void {
  raysOf(light);
  for (const color of [light, "#000000", "#ffffff", ...specks]) spotOf(color);
}

/** A soft spot: light, or, in black, a shadow. */
export function drawSpot(pen: Pen, x: number, y: number, wide: number, high: number, color: string, seen: number): void {
  if (seen <= 0.004) return;
  pen.globalAlpha = Math.min(1, seen);
  pen.drawImage(spotOf(color), x - wide, y - high, 2 * wide, 2 * high);
}

/** Rays that stand on this point, `high` tall. */
export function drawRays(pen: Pen, x: number, y: number, high: number, turn: number, mirrored: boolean, color: string, seen: number): void {
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  if (mirrored) pen.scale(-1, 1);
  pen.globalAlpha = seen;
  pen.drawImage(raysOf(color), -high * 0.55, -high, high * 1.1, high);
  pen.restore();
}

/** A white spark with four points. */
export function drawSpark(pen: Pen, x: number, y: number, size: number, seen: number): void {
  if (seen <= 0.01) return;
  pen.save();
  pen.translate(x, y);
  pen.globalAlpha = seen;
  pen.fillStyle = "#ffffff";
  for (const turn of [0, Math.PI / 2]) {
    pen.rotate(turn);
    pen.beginPath();
    pen.moveTo(-size, 0);
    pen.quadraticCurveTo(0, size * 0.07, size, 0);
    pen.quadraticCurveTo(0, -size * 0.07, -size, 0);
    pen.fill();
  }
  pen.restore();
}
