/**
 * A flock of birds that makes the characters of a countdown. A character that
 * changes takes off, swirls and settles into the next one; the others stay
 * where they are. It draws only while something flies.
 */

export interface Glyph {
  readonly char: string;
  /** Left edge and baseline, in the canvas's own units. */
  readonly x: number;
  readonly y: number;
}

export interface FlockLook {
  /** A CSS font, and its size in the same units as the glyphs' places. */
  readonly font: string;
  readonly size: number;
  readonly color: string;
  /** Device pixels to one unit. */
  readonly density: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

interface Bird {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  /** Settles this much later than the first. */
  readonly lag: number;
  readonly phase: number;
}

interface Cell {
  glyph: Glyph;
  birds: Bird[];
  /** 1 in full flight, 0 settling. */
  chaos: number;
  /** 0 a flock, 1 the solid character it has settled into. */
  solid: number;
}

/** How wild a flight is: the flock's arrival, and one character's change. */
const ARRIVAL = 1.05;
const CHANGE = 0.62;
/** Chaos lost in a second: a changed second is readable again well before the next one. */
const CALMING = 2.3;
const LEAVING_SECONDS = 0.4;
/** How long the settled birds take to close into the solid character. */
const CLOSING_SECONDS = 0.22;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** The distance between two birds at rest: fine enough to read, and never below what a screen can show. */
export function birdStep(size: number, density: number): number {
  return Math.max(size / 27, 2.6 / density);
}

/** The grid points covered by ink: `alpha` is the picture of a character, row by row. */
export function inkPoints(alpha: (x: number, y: number) => number, width: number, height: number, step: number): readonly Point[] {
  const points: Point[] = [];
  for (let y = step / 2; y < height; y += step) {
    for (let x = step / 2; x < width; x += step) {
      if (alpha(Math.floor(x), Math.floor(y)) > 110) points.push({ x, y });
    }
  }
  return points;
}

/**
 * The birds for a character's points: the ones already there first, so that
 * they fly on into it; more of them start from among those, and the ones too
 * many are given back.
 */
export function assign<T>(held: readonly T[], points: number, more: (from: T | undefined) => T): { readonly birds: T[]; readonly spare: T[] } {
  const birds = held.slice(0, points);
  for (let index = birds.length; index < points; index += 1) {
    birds.push(more(held.length === 0 ? undefined : held[index % held.length]));
  }
  return { birds, spare: held.slice(points) };
}

function shuffled<T>(items: readonly T[]): T[] {
  const mixed = [...items];
  for (let index = mixed.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    [mixed[index], mixed[other]] = [mixed[other]!, mixed[index]!];
  }
  return mixed;
}

export class Flock {
  private cells: Cell[] = [];
  private leaving: { bird: Bird; left: number }[] = [];
  private look: FlockLook | null = null;
  private readonly shapes = new Map<string, readonly Point[]>();
  private frame = 0;
  private last = 0;
  private time = 0;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly pen: CanvasRenderingContext2D
  ) {}

  /** Null where a canvas cannot be drawn on. */
  static on(canvas: HTMLCanvasElement): Flock | null {
    const pen = canvas.getContext("2d");
    return pen === null ? null : new Flock(canvas, pen);
  }

  /** Shows these characters on a canvas of this size; the ones that changed fly. */
  show(glyphs: readonly Glyph[], look: FlockLook, width: number, height: number): void {
    const known = this.look;
    if (known === null || known.font !== look.font || known.density !== look.density) this.shapes.clear();
    const redrawn = known !== null && (known.size !== look.size || known.density !== look.density);
    this.look = look;
    const [w, h] = [Math.round(width * look.density), Math.round(height * look.density)];
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const arrival = this.cells.length === 0;
    this.cells = glyphs.map((glyph, index) => {
      const cell = this.cells[index];
      const same = cell !== undefined && cell.glyph.char === glyph.char;
      if (same && !redrawn && cell.glyph.x === glyph.x && cell.glyph.y === glyph.y) return cell;
      const chaos = same ? 0 : arrival ? ARRIVAL : CHANGE;
      return { glyph, birds: this.settle(cell?.birds ?? [], glyph, look, same), chaos, solid: same ? 1 : 0 };
    });
    this.start();
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private settle(held: readonly Bird[], glyph: Glyph, look: FlockLook, still: boolean): Bird[] {
    const shape = this.shape(glyph.char, look);
    const points = still ? shape : shuffled(shape);
    const spread = look.size * 0.9;
    const { birds, spare } = assign(held, points.length, (from) => ({
      x: (from?.x ?? glyph.x + look.size * 0.3) + (Math.random() - 0.5) * (from === undefined ? spread * 2 : 2),
      y: (from?.y ?? glyph.y - look.size * 0.35) + (Math.random() - 0.5) * (from === undefined ? spread : 2),
      vx: from?.vx ?? 0,
      vy: from?.vy ?? 0,
      tx: 0,
      ty: 0,
      lag: Math.random() * 0.22,
      phase: Math.random() * 7
    }));
    birds.forEach((bird, index) => {
      bird.tx = glyph.x + points[index]!.x;
      bird.ty = glyph.y + points[index]!.y;
      if (still) [bird.x, bird.y, bird.vx, bird.vy] = [bird.tx, bird.ty, 0, 0];
    });
    if (!still) this.leaving.push(...spare.map((bird) => ({ bird, left: LEAVING_SECONDS * (0.5 + Math.random() / 2) })));
    return birds;
  }

  /** A character's points from its left edge and baseline. */
  private shape(char: string, look: FlockLook): readonly Point[] {
    const known = this.shapes.get(char);
    if (known !== undefined) return known;
    const { density, size } = look;
    const sheet = document.createElement("canvas");
    const [w, h] = [Math.ceil(size * 1.3 * density), Math.ceil(size * 1.5 * density)];
    sheet.width = w;
    sheet.height = h;
    const pen = sheet.getContext("2d", { willReadFrequently: true });
    if (pen === null) return [];
    const baseline = size * 1.1;
    pen.scale(density, density);
    pen.font = look.font;
    pen.fillText(char, size * 0.1, baseline);
    const { data } = pen.getImageData(0, 0, w, h);
    const points = inkPoints((x, y) => data[(y * w + x) * 4 + 3]!, w, h, birdStep(size, density) * density).map(({ x, y }) => ({
      x: x / density - size * 0.1,
      y: y / density - baseline
    }));
    this.shapes.set(char, points);
    return points;
  }

  private start(): void {
    if (this.frame !== 0) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    const seconds = clamp((now - this.last) / 1000, 0, 0.033);
    this.last = now;
    this.time += seconds;
    const flying = this.fly(seconds);
    this.draw();
    this.frame = flying ? requestAnimationFrame(this.tick) : 0;
  };

  /** Moves every bird by this much time; false once all of them sit. */
  private fly(seconds: number): boolean {
    const size = this.look?.size ?? 0;
    let flying = this.leaving.length > 0;
    for (const cell of this.cells) {
      cell.chaos = Math.max(0, cell.chaos - seconds * CALMING);
      let restless = false;
      for (const bird of cell.birds) {
        if (bird.x === bird.tx && bird.y === bird.ty && cell.chaos === 0) continue;
        this.move(bird, clamp(cell.chaos - bird.lag, 0, 1), size, seconds);
        const close = Math.abs(bird.x - bird.tx) + Math.abs(bird.y - bird.ty) < size * 0.004;
        if (cell.chaos === 0 && close && Math.hypot(bird.vx, bird.vy) < size * 0.05) {
          [bird.x, bird.y, bird.vx, bird.vy] = [bird.tx, bird.ty, 0, 0];
        } else restless = true;
      }
      if (cell.chaos === 0) cell.solid = Math.min(1, cell.solid + seconds / CLOSING_SECONDS);
      flying ||= restless || cell.solid < 1;
    }
    for (const one of this.leaving) {
      one.left -= seconds;
      this.move(one.bird, 1, size, seconds);
    }
    this.leaving = this.leaving.filter((one) => one.left > 0);
    return flying;
  }

  /** In flight the birds share a stream of air; as they calm, each is drawn to its own place. */
  private move(bird: Bird, wild: number, size: number, seconds: number): void {
    const turn = Math.sin((bird.x / size) * 1.7 + this.time * 2.1) * 1.8 + Math.cos((bird.y / size) * 2 - this.time * 1.7) * 1.8 + bird.phase * 0.14;
    const home = 230 * (1 - wild);
    bird.vx += ((bird.tx - bird.x) * home + Math.cos(turn) * size * 24 * wild) * seconds;
    bird.vy += ((bird.ty - bird.y) * home + (Math.sin(turn) * 24 - 7) * size * wild) * seconds;
    const drag = Math.max(0, 1 - seconds * (3 + 20 * (1 - wild)));
    bird.vx *= drag;
    bird.vy *= drag;
    bird.x += bird.vx * seconds;
    bird.y += bird.vy * seconds;
  }

  private draw(): void {
    const { pen, look } = this;
    if (look === null) return;
    const step = birdStep(look.size, look.density);
    pen.setTransform(look.density, 0, 0, look.density, 0, 0);
    pen.clearRect(0, 0, this.canvas.width / look.density, this.canvas.height / look.density);
    pen.fillStyle = pen.strokeStyle = look.color;
    pen.lineCap = pen.lineJoin = "round";
    pen.lineWidth = step * 0.5;
    pen.font = look.font;
    pen.beginPath();
    for (const cell of this.cells) {
      pen.globalAlpha = cell.solid;
      if (cell.solid > 0) pen.fillText(cell.glyph.char, cell.glyph.x, cell.glyph.y);
      if (cell.solid < 1) for (const bird of cell.birds) this.trace(bird, step, look.size);
    }
    pen.globalAlpha = 1;
    pen.stroke();
    for (const { bird, left } of this.leaving) {
      pen.globalAlpha = Math.min(1, left / LEAVING_SECONDS);
      pen.beginPath();
      this.trace(bird, step, look.size);
      pen.stroke();
    }
  }

  /** A bird on the wing is a flapping "v" along its way; one that sits is a short dash. */
  private trace(bird: Bird, step: number, size: number): void {
    const { pen } = this;
    const speed = Math.hypot(bird.vx, bird.vy);
    if (speed < size * 0.25) {
      pen.moveTo(bird.x - step * 0.3, bird.y + step * 0.12);
      pen.lineTo(bird.x + step * 0.3, bird.y - step * 0.12);
      return;
    }
    const length = step * (0.9 + Math.min(speed / size, 4) * 0.45);
    const [nx, ny] = [(bird.vx / speed) * length, (bird.vy / speed) * length];
    const flap = 0.35 + Math.sin(this.time * 24 + bird.phase) * 0.4;
    pen.moveTo(bird.x - nx - ny * flap, bird.y - ny + nx * flap);
    pen.lineTo(bird.x, bird.y);
    pen.lineTo(bird.x - nx + ny * flap, bird.y - ny - nx * flap);
  }
}
