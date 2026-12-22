import type { Point } from "./geometry";
import { FLAT, FULL, glow, type Make, type Mark, type Pen } from "./particles";

/** What stands on the table for a while: lightning, the cracks it leaves, ice and a portal. Sizes are in 1/80 of a tile's width, from the middle of the slammed tile. */

const ease = (part: number): number => 1 - (1 - Math.min(1, Math.max(0, part))) ** 3;

/** A line from `from` to `to` that breaks `times` times over, by `rough` at first and by half as much each time after. */
function jagged({ between }: Make, from: Point, to: Point, rough: number, times: number): readonly Point[] {
  let points: readonly Point[] = [from, to];
  for (let time = 0; time < times; time++) {
    const by = rough / 2 ** time;
    points = points.flatMap((point, nth) => {
      const before = points[nth - 1];
      return before === undefined ? [point] : [{ x: (before.x + point.x) / 2 + between(-by, by), y: (before.y + point.y) / 2 + between(-by, by) }, point];
    });
  }
  return points;
}

function stroke(pen: Pen, points: readonly Point[], width: number, color: string, seen: number): void {
  pen.globalAlpha = Math.min(1, seen);
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  points.forEach(({ x, y }, nth) => (nth === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
  pen.stroke();
}

export function bolt(make: Make, from: Point, to: Point, { width, life, rough, times }: { readonly width: number; readonly life: number; readonly rough: number; readonly times: number }): Mark {
  const points = jagged(make, from, to, rough, times);
  return {
    age: 0,
    life,
    draw: (pen, part) => {
      // It trembles as it goes out.
      const seen = (1 - part) * (make.between(0, 1) < 0.2 ? 0.45 : 1);
      stroke(pen, points, width * 4.5, "#2f8fff", seen * 0.16);
      stroke(pen, points, width * 1.8, "#73d0ff", seen * 0.5);
      stroke(pen, points, width * 0.6, "#ffffff", seen);
    }
  };
}

/** Cracks in the table that still glow, all round the tile. */
export function cracks(make: Make): Mark {
  const { between } = make;
  const lines = Array.from({ length: 9 }, (_, nth) => {
    const angle = (nth / 9) * FULL;
    return jagged(make, { x: 0, y: 0 }, { x: Math.cos(angle + between(-0.2, 0.2)) * between(110, 210), y: Math.sin(angle) * between(110, 190) }, 26, 4);
  });
  return {
    age: 0,
    life: 1.5,
    draw: (pen, part) => {
      const seen = (1 - part) ** 2;
      for (const line of lines) {
        stroke(pen, line, 7, "#8fe3ff", seen * 0.25);
        stroke(pen, line, 1.8, "#eafaff", seen);
      }
    }
  };
}

/** One spike of ice, from under the tile outwards. */
export interface Spike {
  readonly angle: number;
  readonly length: number;
  readonly width: number;
  /** In seconds. */
  readonly delay: number;
}

/** Ice that shoots out from under the tile, and stands until it breaks after `life` seconds. */
export function ice(spikes: readonly Spike[], life: number): Mark {
  return {
    age: 0,
    life,
    solid: true,
    draw: (pen, _, age) => {
      for (const { angle, length, width, delay } of spikes) {
        const long = length * ease((age - delay) / 0.2);
        if (long > 0) drawSpike(pen, angle, long, width);
      }
    }
  };
}

function drawSpike(pen: Pen, angle: number, long: number, width: number): void {
  pen.save();
  pen.rotate(angle);
  const light = pen.createLinearGradient(20, 0, long, 0);
  light.addColorStop(0, "#eafcffe8");
  light.addColorStop(0.55, "#8fdcf7b8");
  light.addColorStop(1, "#d8f8ff30");
  pen.globalAlpha = 0.88;
  pen.fillStyle = light;
  pen.beginPath();
  pen.moveTo(20, -width * 0.5);
  pen.lineTo(long * 0.72, -width * 0.55);
  pen.lineTo(long, 0);
  pen.lineTo(long * 0.66, width * 0.5);
  pen.lineTo(20, width * 0.4);
  pen.fill();
  pen.strokeStyle = "#ffffffcc";
  pen.lineWidth = 1.2;
  pen.beginPath();
  pen.moveTo(24, 0);
  pen.lineTo(long, 0);
  pen.moveTo(long * 0.45, 0);
  pen.lineTo(long * 0.72, -width * 0.55);
  pen.stroke();
  pen.restore();
}

const ARMS = ["#8d5bff", "#35d5ff", "#ff62d6", "#6f7bff"] as const;
const LIGHTS_IN_ARM = 46;

/** Four arms of light that turn round the tile; `spread` tells how far they reach and how fast they turn. */
function swirl(life: number, spread: (pen: Pen, part: number) => { readonly radius: number; readonly turns: number; readonly size: number; readonly seen: number }): Mark {
  return {
    age: 0,
    life,
    draw: (pen, part, age) => {
      const { radius, turns, size, seen } = spread(pen, part);
      ARMS.forEach((color, arm) => {
        for (let nth = 0; nth < LIGHTS_IN_ARM; nth++) {
          const out = nth / LIGHTS_IN_ARM;
          const angle = (arm / ARMS.length) * FULL + out * 3.6 - age * turns;
          const away = radius * (0.18 + out);
          glow(pen, Math.cos(angle) * away, Math.sin(angle) * away * FLAT, (13 + 15 * out) * size, color, seen * (1 - out) * 0.6);
        }
      });
    }
  };
}

/** Opens under the tile while it hangs. */
export const portal = (): Mark =>
  swirl(0.98, (pen, part) => {
    const [radius, seen] = [60 + 150 * ease(part * 1.6), Math.min(1, part * 2.2)];
    glow(pen, 0, 0, radius * 0.8, "#6a35ff", seen * 0.55);
    return { radius, turns: 7, size: 1, seen };
  });

/** What the portal bursts into. */
export const galaxy = (): Mark => swirl(1.7, (_, part) => ({ radius: 150 + part * 330, turns: 2.2, size: 1.25, seen: (1 - part) ** 1.4 }));
