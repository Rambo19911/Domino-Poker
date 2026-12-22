/** What flies off a slam and what lights up over it, on one canvas. Sizes are in 1/80 of a tile's width, from the middle of the slammed tile. */

export type Pen = CanvasRenderingContext2D;
export type Random = () => number;

export interface Particle {
  /** A streak of light, a soft light, or a puff of dust. */
  readonly kind: "spark" | "ember" | "dust";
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
}

/** A light that grows and fades in place. */
export interface Mark {
  age: number;
  readonly life: number;
  /** `part`: of its life, 0 to 1. */
  readonly draw: (pen: Pen, part: number, age: number) => void;
}

const FULL = Math.PI * 2;

export interface Make {
  readonly between: (from: number, to: number) => number;
  readonly angle: () => number;
  readonly oneOf: <T>(items: readonly T[]) => T;
  readonly spark: (at: { readonly x: number; readonly y: number }, angle: number, speed: number, color: string, more?: Partial<Particle>) => Particle;
  readonly ember: (at: { readonly x: number; readonly y: number }, color: string, more?: Partial<Particle>) => Particle;
  readonly dust: (more?: Partial<Particle>) => Particle;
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
    }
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

/** `dt` in seconds. */
export function stepParticle(particle: Particle, dt: number): void {
  particle.age += dt;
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
    if (Math.abs(particle.vy) < 60) {
      particle.vy = 0;
      particle.gravity = 0;
    }
  }
}

/** Everything of one moment: the lights add up, and only the dust is laid over the table. */
export function drawAll(pen: Pen, marks: readonly Mark[], particles: readonly Particle[]): void {
  pen.lineCap = pen.lineJoin = "round";
  pen.globalCompositeOperation = "lighter";
  for (const { age, life, draw } of marks) draw(pen, age / life, age);
  pen.globalCompositeOperation = "source-over";
  for (const { kind, x, y, size, color, age, life, density = 0 } of particles) {
    if (kind === "dust") glow(pen, x, y, size * (1 + age / life), color, density * (1 - age / life));
  }
  pen.globalCompositeOperation = "lighter";
  for (const particle of particles) {
    if (particle.kind === "spark") drawSpark(pen, particle);
    if (particle.kind === "ember") drawEmber(pen, particle);
  }
  pen.globalAlpha = 1;
}

function drawSpark(pen: Pen, { x, y, vx, vy, size, color, age, life }: Particle): void {
  const part = age / life;
  pen.globalAlpha = 1 - part;
  pen.strokeStyle = color;
  pen.lineWidth = size * (1 - part * 0.5);
  pen.beginPath();
  pen.moveTo(x, y);
  pen.lineTo(x - vx * 0.024, y - vy * 0.024);
  pen.stroke();
  glow(pen, x, y, size * 3.4, color, (1 - part) * 0.6);
}

function drawEmber(pen: Pen, { x, y, size, color, age, life, sway = 0 }: Particle): void {
  const part = age / life;
  glow(pen, x + Math.sin(age * 5 + sway) * 5, y, size * (1 - part * 0.4), color, Math.sin(Math.min(1, part * 1.15) * Math.PI) * (size > 22 ? 0.5 : 0.8));
}

const glows = new Map<string, HTMLCanvasElement>();

/** A soft light. Its picture is drawn once for each colour. */
export function glow(pen: Pen, x: number, y: number, radius: number, color: string, seen: number): void {
  if (seen <= 0 || radius <= 0) return;
  let picture = glows.get(color);
  if (picture === undefined) glows.set(color, (picture = glowPicture(color)));
  pen.globalAlpha = Math.min(1, seen);
  pen.drawImage(picture, x - radius, y - radius, radius * 2, radius * 2);
}

function glowPicture(color: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const pen = canvas.getContext("2d");
  if (pen === null) return canvas;
  const light = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, "#ffffff");
  light.addColorStop(0.18, color);
  light.addColorStop(0.5, `${color}55`);
  light.addColorStop(1, `${color}00`);
  pen.fillStyle = light;
  pen.fillRect(0, 0, 64, 64);
  return canvas;
}
