import { drawCoin } from "./coin";

/**
 * What flies in an effect and what lights up in it, on one canvas. Sizes are in the effect's own units, from its
 * middle: 1/80 of a tile's width round a slammed tile, and 1/176 of the winner's avatar round that.
 */

export type Pen = CanvasRenderingContext2D;
export type Random = () => number;

export interface Particle {
  /** A streak of light, a soft light, a puff of dust, a splinter of ice, a light on its way in to the tile, or a gold coin. */
  readonly kind: "spark" | "ember" | "dust" | "splinter" | "drawn" | "coin";
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  /** What is left of its speed after 1/60 s. */
  readonly drag: number;
  readonly size: number;
  readonly color: string;
  /** Seconds since it came. */
  age: number;
  readonly life: number;
  /** Where it lands and bounces. */
  readonly floor?: number;
  /** Where in its sway an ember starts. */
  readonly sway?: number;
  /** How well dust is seen, at most. */
  readonly density?: number;
  /** How far a splinter or a coin is turned, and where round the tile a light on its way in is, in radians. */
  turn?: number;
  spin?: number;
  /** How far a coin leans to the side, in radians. */
  readonly lean?: number;
  /** For how long it has lain where it landed, in seconds. */
  lain?: number;
  /** A spark that flickers as it goes out. */
  readonly flickers?: boolean;
  /** How long a spark's streak is: the way it makes in so many seconds. */
  readonly tail?: number;
  /** How far from the tile a light on its way in began. */
  readonly from?: number;
}

/** Something that grows and fades in place. */
export interface Mark {
  age: number;
  readonly life: number;
  /** It lies over the table, as ice does; the others are lights, and add up. */
  readonly solid?: true;
  /** It stands as high as the tiles, 0 to 1 of it by now: the slammed tile throws a shadow on it, and what the player has to read lies over it: their own hand, the open tiles of the others and each tile that comes later. */
  readonly stones?: (age: number) => number;
  /** It lies on the slammed tile itself. It is drawn from the middle of the tile, as that lies now, and the tile's edge is the pen's path. */
  readonly onTile?: true;
  /** It belongs to what comes before the strike, and is gone with it. */
  readonly untilStrike?: true;
  /** Where the slammed tile is taken away before this age, it is this old at once: what should have ended on the tile ends now. */
  readonly endsFrom?: number;
  /** `part`: of its life, 0 to 1. */
  readonly draw: (pen: Pen, part: number, age: number) => void;
}

export const FULL = Math.PI * 2;
/** A swirl is seen a little from the side. */
export const FLAT = 0.86;

export interface Make {
  readonly between: (from: number, to: number) => number;
  readonly angle: () => number;
  readonly oneOf: <T>(items: readonly T[]) => T;
  readonly spark: (at: { readonly x: number; readonly y: number }, angle: number, speed: number, color: string, more?: Partial<Particle>) => Particle;
  readonly ember: (at: { readonly x: number; readonly y: number }, color: string, more?: Partial<Particle>) => Particle;
  readonly dust: (more?: Partial<Particle>) => Particle;
  readonly splinter: (at: { readonly x: number; readonly y: number }, angle: number, speed: number, color: string) => Particle;
  readonly drawn: (color: string) => Particle;
  readonly coin: (at: { readonly x: number; readonly y: number }, vx: number, vy: number, more: Pick<Particle, "life" | "floor">) => Particle;
}

export function makeWith(random: Random): Make {
  const between = (from: number, to: number): number => from + random() * (to - from);
  const angle = (): number => between(0, FULL);
  return {
    between,
    angle,
    oneOf: (items) => items[Math.min(items.length - 1, Math.floor(random() * items.length))]!,
    spark: ({ x, y }, towards, speed, color, more) => ({ kind: "spark", x, y, vx: Math.cos(towards) * speed, vy: Math.sin(towards) * speed, gravity: 900, drag: 0.985, size: between(1.4, 3.2), color, age: 0, life: between(0.5, 1.1), ...more }),
    ember: ({ x, y }, color, more) => ({ kind: "ember", x, y, vx: between(-40, 40), vy: between(-150, -40), gravity: -20, drag: 0.99, size: between(3, 8), color, age: 0, life: between(0.8, 1.8), sway: between(0, 9), ...more }),
    dust: (more) => {
      const towards = angle();
      return { kind: "dust", x: Math.cos(towards) * 50, y: Math.sin(towards) * 70, vx: Math.cos(towards) * between(60, 240), vy: Math.sin(towards) * between(60, 240), gravity: 0, drag: 0.93, size: between(14, 34), color: "#9fb8ab", age: 0, life: between(0.5, 1), density: 0.1, ...more };
    },
    splinter: ({ x, y }, towards, speed, color) => ({ kind: "splinter", x, y, vx: Math.cos(towards) * speed, vy: Math.sin(towards) * speed - 160, gravity: 1100, drag: 0.985, size: between(5, 17), color, age: 0, life: between(0.6, 1.2), turn: angle(), spin: between(-14, 14) }),
    drawn: (color) => drawnAt({ kind: "drawn", x: 0, y: 0, vx: 0, vy: 0, gravity: 0, drag: 1, size: between(4, 10), color, age: 0, life: between(0.35, 0.6), turn: angle(), from: between(180, 460) }),
    coin: ({ x, y }, vx, vy, more) => ({ kind: "coin", x, y, vx, vy, gravity: 1250, drag: 0.998, size: between(16, 32), color: "#e9b949", age: 0, turn: angle(), spin: between(5, 15) * (random() < 0.5 ? -1 : 1), lean: between(-0.7, 0.7), ...more })
  };
}

/** A wave of light over the table, from the slammed tile outwards. */
export function ring(color: string, { speed, width, life }: { readonly speed: number; readonly width: number; readonly life: number }): Mark {
  return {
    age: 0,
    life,
    draw: (pen, part, age) => {
      const radius = 30 + speed * age * (1 - 0.35 * part);
      const seen = (1 - part) ** 1.6;
      pen.strokeStyle = color;
      for (const [wide, bright] of [[3.4, 0.07], [2, 0.14], [1, 0.28], [0.22, 0.85]] as const) {
        pen.globalAlpha = seen * bright;
        pen.lineWidth = width * wide * (1 - part * 0.5);
        pen.beginPath();
        pen.arc(0, 0, radius, 0, FULL);
        pen.stroke();
      }
    }
  };
}

/** How far from the tile a light on its way in still is. */
const distanceOf = ({ age, life, from = 0 }: Particle): number => from * (1 - Math.min(1, age / life)) ** 3 + 16;

function drawnAt(particle: Particle): Particle {
  const [away, turn] = [distanceOf(particle), particle.turn ?? 0];
  particle.x = Math.cos(turn) * away;
  particle.y = Math.sin(turn) * away * FLAT;
  return particle;
}

/** `dt` in seconds. */
export function stepParticle(particle: Particle, dt: number): void {
  particle.age += dt;
  if (particle.kind === "drawn") {
    // The nearer, the faster it goes round.
    particle.turn = (particle.turn ?? 0) + dt * (3 + 900 / (distanceOf(particle) + 60));
    drawnAt(particle);
    return;
  }
  if (particle.lain !== undefined) return lie(particle, particle.lain + dt, dt);
  if (particle.spin !== undefined) particle.turn = (particle.turn ?? 0) + particle.spin * dt;
  particle.vy += particle.gravity * dt;
  const slowed = particle.drag ** (dt * 60);
  particle.vx *= slowed;
  particle.vy *= slowed;
  particle.x += particle.vx * dt;
  particle.y += particle.vy * dt;
  if (particle.floor !== undefined && particle.y > particle.floor && particle.vy > 0) {
    particle.y = particle.floor;
    particle.vy *= -0.42;
    particle.vx *= 0.7;
    if (particle.spin !== undefined) particle.spin *= 0.55;
    if (Math.abs(particle.vy) < 60) {
      particle.vy = 0;
      particle.gravity = 0;
      if (particle.kind === "coin") particle.lain = 0;
    }
  }
}

/** A coin that bounces no more slides to a stop, and falls over on the nearer of its faces. */
function lie(coin: Particle, lain: number, dt: number): void {
  coin.lain = lain;
  const slowed = 0.86 ** (dt * 60);
  coin.vx *= slowed;
  coin.x += coin.vx * dt;
  const turn = coin.turn ?? 0;
  const face = Math.round(turn / Math.PI) * Math.PI;
  coin.turn = face + (turn - face) * slowed;
}

/** Everything of one moment that is under the slammed tile: the lights add up, and only ice, stones, dust and coins are laid over the table. */
export function drawAll(pen: Pen, marks: readonly Mark[], particles: readonly Particle[]): void {
  pen.lineCap = pen.lineJoin = "round";
  pen.globalCompositeOperation = "lighter";
  drawMarks(pen, marks.filter(({ solid }) => solid !== true));
  pen.globalCompositeOperation = "source-over";
  drawMarks(pen, marks.filter(({ solid }) => solid === true));
  drawKinds(pen, particles, { dust: drawDust, splinter: drawSplinter, coin: drawCoin });
  pen.globalCompositeOperation = "lighter";
  drawKinds(pen, particles, { spark: drawSpark, ember: drawEmber, drawn: drawDrawn });
  pen.globalAlpha = 1;
}

function drawSpark(pen: Pen, { x, y, vx, vy, size, color, age, life, flickers, tail = 0.024 }: Particle): void {
  const part = age / life;
  const seen = (1 - part) * (flickers === true && part > 0.4 && Math.sin(age * 70 + vx) < 0 ? 0.15 : 1);
  pen.globalAlpha = seen;
  pen.strokeStyle = color;
  pen.lineWidth = size * (1 - part * 0.5);
  pen.beginPath();
  pen.moveTo(x, y);
  pen.lineTo(x - vx * tail, y - vy * tail);
  pen.stroke();
  glow(pen, x, y, size * 3.4, color, seen * 0.6);
}

function drawEmber(pen: Pen, { x, y, size, color, age, life, sway = 0 }: Particle): void {
  const part = age / life;
  glow(pen, x + Math.sin(age * 5 + sway) * 5, y, size * (1 - part * 0.4), color, Math.sin(Math.min(1, part * 1.15) * Math.PI) * (size > 22 ? 0.5 : 0.8));
}

export function drawMarks(pen: Pen, marks: readonly Mark[]): void {
  for (const { age, life, draw } of marks) draw(pen, age / life, age);
}

function drawKinds(pen: Pen, particles: readonly Particle[], kinds: Partial<Record<Particle["kind"], (pen: Pen, particle: Particle) => void>>): void {
  for (const particle of particles) kinds[particle.kind]?.(pen, particle);
}

function drawDust(pen: Pen, { x, y, size, color, age, life, density = 0 }: Particle): void {
  glow(pen, x, y, size * (1 + age / life), color, density * (1 - age / life));
}

function drawDrawn(pen: Pen, { x, y, size, color, age, life }: Particle): void {
  glow(pen, x, y, size, color, Math.min(1, (age / life) * 4) * 0.9);
}

function drawSplinter(pen: Pen, { x, y, size, color, age, life, turn = 0 }: Particle): void {
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  pen.globalAlpha = Math.min(1, (1 - age / life) * 1.6) * 0.9;
  pen.fillStyle = color;
  pen.strokeStyle = "#ffffff";
  pen.lineWidth = 1;
  pen.beginPath();
  pen.moveTo(-size, size * 0.3);
  pen.lineTo(size * 0.2, -size * 0.55);
  pen.lineTo(size, size * 0.4);
  pen.closePath();
  pen.fill();
  pen.stroke();
  pen.restore();
}

/** A round spot that is drawn once for each colour, and then only made larger or smaller. `stops`: its colours from the middle out. */
function spotOf(side: number, stops: (color: string) => readonly (readonly [at: number, color: string])[]): typeof glow {
  const pictures = new Map<string, HTMLCanvasElement>();
  return (pen, x, y, radius, color, seen) => {
    if (seen <= 0 || radius <= 0) return;
    let picture = pictures.get(color);
    if (picture === undefined) pictures.set(color, (picture = spotPicture(side, stops(color))));
    pen.globalAlpha = Math.min(1, seen);
    pen.drawImage(picture, x - radius, y - radius, radius * 2, radius * 2);
  };
}

function spotPicture(side: number, stops: readonly (readonly [at: number, color: string])[]): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const pen = canvas.getContext("2d");
  if (pen === null) return canvas;
  const middle = side / 2;
  const spot = pen.createRadialGradient(middle, middle, 0, middle, middle, middle);
  for (const [at, color] of stops) spot.addColorStop(at, color);
  pen.fillStyle = spot;
  pen.fillRect(0, 0, side, side);
  return canvas;
}

/** A soft light. */
export const glow: (pen: Pen, x: number, y: number, radius: number, color: string, seen: number) => void = spotOf(64, (color) => [[0, "#ffffff"], [0.18, color], [0.5, `${color}55`], [1, `${color}00`]]);

/** One colour that fades from its middle: the light behind a stone, or the dark under it. */
export const haze: typeof glow = spotOf(128, (color) => [[0, color], [1, `${color}00`]]);
