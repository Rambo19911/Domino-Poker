/**
 * Threads of mycelium between cards: they grow from one to the other, send out
 * short branches, thicken once they have arrived, and carry glowing nutrients
 * along. Two canvases: the threads, drawn again only while one of them
 * changes, and over them the nutrients.
 */
export interface MyceliumPoint {
  readonly x: number;
  readonly y: number;
}

export interface MyceliumThread {
  readonly id: string;
  /** Corner points of its way; the thread itself bends and wavers between them. */
  readonly points: readonly MyceliumPoint[];
  /** What it leads to: told when nutrients arrive. */
  readonly to: string;
  /** How much of it is alive, 0 to 1; the rest is a faint line of where it would go. */
  readonly alive: number;
  /** Threads there from the start grow in this order. */
  readonly order: number;
  /** Drawn brighter than the others, in its own ink when it is the viewer's. */
  readonly tone: "plain" | "own" | "lit" | "dim";
}

/** Colours as "r g b". */
export interface MyceliumInks {
  readonly line: string;
  readonly glow: string;
  readonly own: string;
}

export interface MyceliumBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Branch {
  readonly path: Path;
  /** Part of the thread it leaves from. */
  readonly at: number;
}

interface Strand {
  spec: MyceliumThread;
  path: Path;
  branches: readonly Branch[];
  /** Part grown so far, 0 to 1. */
  grown: number;
  /** 0 a new hair, 1 a strand that has thickened. */
  thick: number;
  /** Seconds until it starts. */
  wait: number;
}

interface Nutrient {
  readonly strand: Strand;
  /** Units along the thread. */
  d: number;
  wait: number;
}

/** A line of points with the length up to each. */
export interface Path {
  readonly points: readonly MyceliumPoint[];
  readonly lengths: readonly number[];
  readonly total: number;
}

const GROWTH = 330;
const THICKENING = 1.3;
const NUTRIENT_SPEED = 190;
/** Seconds between two stages starting to grow. */
const ORDER_SECONDS = 0.55;
/** Seconds between the quiet flows of nutrients along threads that stand. */
const FLOW_SECONDS = 1.1;
const LONGEST_STEP = 0.034;

/** Always the same number from 0 to 1 for the same three: the threads look the same after a redraw. */
function noise(a: number, b: number, c: number): number {
  const wave = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43_758.5453;
  return wave - Math.floor(wave);
}

export function seedOf(id: string): number {
  let seed = 7;
  for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) % 9_973;
  return seed;
}

export function pathOf(points: readonly MyceliumPoint[]): Path {
  const lengths = [0];
  points.slice(1).forEach((point, index) => {
    const before = points[index]!;
    lengths.push(lengths[index]! + Math.hypot(point.x - before.x, point.y - before.y));
  });
  return { points, lengths, total: lengths.at(-1)! };
}

/** The point this far along the path. */
export function pointAt(path: Path, distance: number): MyceliumPoint {
  const { points, lengths } = path;
  let index = 1;
  while (index < points.length - 1 && lengths[index]! < distance) index += 1;
  const from = points[index - 1]!;
  const to = points[index] ?? from;
  const length = (lengths[index] ?? 0) - lengths[index - 1]!;
  const part = length === 0 ? 0 : Math.max(0, Math.min(1, (distance - lengths[index - 1]!) / length));
  return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
}

/** Rounds the corners of a line twice; its ends stay. */
export function rounded(points: readonly MyceliumPoint[]): readonly MyceliumPoint[] {
  let line = points;
  for (let round = 0; round < 2 && line.length > 2; round += 1) {
    const cut = line.slice(1).flatMap((to, index) => {
      const from = line[index]!;
      const between = (part: number) => ({ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
      return [between(0.25), between(0.75)];
    });
    line = [line[0]!, ...cut, line.at(-1)!];
  }
  return line;
}

/** The line a thread grows: rounded, and wavering by about a pixel, as nothing that grows is straight. */
function grownLine(points: readonly MyceliumPoint[], seed: number): Path {
  const line = rounded(points);
  return pathOf(
    line.map((point, index) => {
      if (index < 2 || index > line.length - 3) return point;
      return { x: point.x + Math.sin(index * 0.9 + seed) * 0.9, y: point.y + Math.cos(index * 0.7 + seed) * 1.1 };
    })
  );
}

/** Short side threads that lead nowhere; one that would touch a card ends before it. */
function branchesOf(path: Path, seed: number, blocked: (point: MyceliumPoint) => boolean): readonly Branch[] {
  const count = Math.min(5, 1 + Math.floor(path.total / 70));
  return Array.from({ length: count }, (_, index) => {
    const at = 0.12 + 0.76 * noise(seed, index, 1);
    const start = pointAt(path, path.total * at);
    const ahead = pointAt(path, path.total * at + 6);
    const side = noise(seed, index, 2) < 0.5 ? -1 : 1;
    let angle = Math.atan2(ahead.y - start.y, ahead.x - start.x) + side * (0.6 + 0.8 * noise(seed, index, 3));
    const points = [start];
    const steps = 3 + Math.floor(9 * noise(seed, index, 4));
    for (let step = 0; step < steps; step += 1) {
      angle += (noise(seed + index, step, 5) - 0.5) * 0.8;
      const last = points.at(-1)!;
      const next = { x: last.x + Math.cos(angle) * 6, y: last.y + Math.sin(angle) * 6 };
      if (blocked(next)) break;
      points.push(next);
    }
    return { path: pathOf(points), at };
  }).filter((branch) => branch.path.points.length > 2);
}

export class Mycelium {
  private strands = new Map<string, Strand>();
  private nutrients: Nutrient[] = [];
  private inks: MyceliumInks = { line: "255 255 255", glow: "255 200 110", own: "255 255 255" };
  private width = 0;
  private height = 0;
  private started = false;
  private frame = 0;
  private last = 0;
  private flow = FLOW_SECONDS;

  private constructor(
    private readonly threads: CanvasRenderingContext2D,
    private readonly sparks: CanvasRenderingContext2D,
    /** False: the threads are drawn as they will stand, and nothing moves. */
    private readonly moving: boolean,
    private readonly onFed: (to: string) => void
  ) {}

  /** Null where a canvas cannot be drawn on. */
  static on(threads: HTMLCanvasElement, sparks: HTMLCanvasElement, moving: boolean, onFed: (to: string) => void): Mycelium | null {
    const under = threads.getContext("2d");
    const over = sparks.getContext("2d");
    return under === null || over === null ? null : new Mycelium(under, over, moving, onFed);
  }

  /** The canvases' size and colours. The threads are given again after it. */
  look(width: number, height: number, density: number, inks: MyceliumInks): void {
    this.width = width;
    this.height = height;
    this.inks = inks;
    for (const pen of [this.threads, this.sparks]) {
      pen.canvas.width = Math.round(width * density);
      pen.canvas.height = Math.round(height * density);
      pen.setTransform(density, 0, 0, density, 0, 0);
      pen.lineCap = "round";
      pen.lineJoin = "round";
    }
  }

  /** The threads there are. One that was there keeps what it has grown, wherever it leads now. */
  show(threads: readonly MyceliumThread[], cards: readonly MyceliumBox[]): void {
    const blocked = (point: MyceliumPoint): boolean => this.outside(point) || cards.some((card) => within(card, point));
    const held = this.strands;
    this.strands = new Map(threads.map((spec) => [spec.id, this.strandOf(spec, held.get(spec.id), blocked)]));
    this.nutrients = this.nutrients.filter((each) => this.strands.get(each.strand.spec.id) === each.strand);
    this.started ||= threads.length > 0;
    this.draw();
    if (this.moving && this.frame === 0 && this.strands.size > 0) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private strandOf(spec: MyceliumThread, held: Strand | undefined, blocked: (point: MyceliumPoint) => boolean): Strand {
    const strand = held ?? { spec, path: pathOf(spec.points), branches: [], grown: 0, thick: 0, wait: this.started ? 0 : spec.order * ORDER_SECONDS + 0.4 * noise(seedOf(spec.id), 1, 1) };
    if (held === undefined || held.spec.points !== spec.points) {
      const seed = seedOf(spec.id);
      strand.path = grownLine(spec.points, seed);
      strand.branches = branchesOf(strand.path, seed, blocked);
    }
    strand.spec = spec;
    if (!this.moving) {
      strand.grown = spec.alive;
      strand.thick = spec.alive === 1 ? 1 : 0;
    }
    return strand;
  }

  private outside(point: MyceliumPoint): boolean {
    return point.x < 3 || point.y < 3 || point.x > this.width - 3 || point.y > this.height - 3;
  }

  private readonly tick = (now: number): void => {
    const dt = Math.max(0, Math.min((now - this.last) / 1_000, LONGEST_STEP));
    this.last = now;
    let changed = false;
    for (const strand of this.strands.values()) changed = this.grow(strand, dt) || changed;
    if (changed) this.draw();
    this.feed(dt);
    this.carry(dt);
    // Nothing grows and nothing can flow: the picture stands until the next change.
    const idle = !changed && this.nutrients.length === 0 && ![...this.strands.values()].some((strand) => strand.spec.alive > 0);
    this.frame = idle ? 0 : requestAnimationFrame(this.tick);
  };

  /** One step of growth; false when the strand stands. */
  private grow(strand: Strand, dt: number): boolean {
    const { alive } = strand.spec;
    if (strand.wait > 0) {
      strand.wait -= dt;
      return false;
    }
    if (strand.grown < alive) {
      // It grows in spurts, as the real one does.
      const spurt = 0.55 + 0.9 * noise(Math.floor((strand.grown * strand.path.total) / 26), seedOf(strand.spec.id), 6);
      strand.grown = Math.min(alive, strand.grown + (GROWTH * spurt * dt) / Math.max(1, strand.path.total));
      if (strand.grown === 1) this.send(strand, 4);
      return true;
    }
    if (strand.grown === 1 && strand.thick < 1) {
      strand.thick = Math.min(1, strand.thick + THICKENING * dt);
      return true;
    }
    return false;
  }

  private send(strand: Strand, count: number): void {
    for (let index = 0; index < count; index += 1) {
      this.nutrients.push({ strand, d: 0, wait: index * 0.09 });
    }
  }

  /** Now and then a few nutrients along a thread that stands; along the lit ones, first. */
  private feed(dt: number): void {
    this.flow -= dt;
    if (this.flow > 0) return;
    this.flow = FLOW_SECONDS;
    const standing = [...this.strands.values()].filter((strand) => strand.grown === 1 && strand.spec.tone !== "dim");
    const lit = standing.filter((strand) => strand.spec.tone === "lit");
    if (lit.length > 0) return lit.forEach((strand) => this.send(strand, 2));
    const next = standing[Math.floor(Math.random() * standing.length)];
    if (next !== undefined) this.send(next, 3);
  }

  private carry(dt: number): void {
    const pen = this.sparks;
    pen.clearRect(0, 0, this.width, this.height);
    this.nutrients = this.nutrients.filter((each) => {
      if (each.wait > 0) {
        each.wait -= dt;
        return true;
      }
      each.d += NUTRIENT_SPEED * dt;
      if (each.d >= each.strand.path.total) {
        this.onFed(each.strand.spec.to);
        return false;
      }
      const { x, y } = pointAt(each.strand.path, each.d);
      const ink = this.inkOf(each.strand);
      dot(pen, x, y, 5.5, `rgb(${ink} / 0.26)`);
      dot(pen, x, y, 2, `rgb(${ink})`);
      dot(pen, x, y, 1, "rgb(255 255 255 / 0.85)");
      return true;
    });
  }

  private inkOf(strand: Strand): string {
    return strand.spec.tone === "own" ? this.inks.own : this.inks.glow;
  }

  private draw(): void {
    this.threads.clearRect(0, 0, this.width, this.height);
    const strands = [...this.strands.values()];
    for (const strand of strands) this.drawPlan(strand);
    // The lit ones and the viewer's own lie over the others.
    for (const tones of [["dim", "plain"], ["own", "lit"]] as const) {
      for (const strand of strands) {
        if ((tones as readonly string[]).includes(strand.spec.tone)) this.drawAlive(strand);
      }
    }
  }

  private drawPlan(strand: Strand): void {
    if (strand.grown === 1) return;
    stroke(this.threads, strand.path, strand.path.total, 1, `rgb(${this.inks.line} / 0.26)`);
  }

  private drawAlive(strand: Strand): void {
    const { grown, thick, path, spec } = strand;
    if (grown <= 0) return;
    const pen = this.threads;
    const ink = this.inkOf(strand);
    const strong = spec.tone === "lit" || spec.tone === "own";
    const light = spec.tone === "dim" ? 0.3 : 1;
    const length = path.total * grown;
    if (thick > 0) stroke(pen, path, length, 1.2 + (strong ? 7 : 4.5) * thick, `rgb(${ink} / ${(strong ? 0.26 : 0.09) * thick * light})`);
    stroke(pen, path, length, 1.1 + (strong ? 1.2 : 0.5) * thick, `rgb(${ink} / ${(strong ? 0.95 : 0.54) * light})`);
    for (const branch of strand.branches) {
      const reach = Math.max(0, grown - branch.at) * path.total * 0.6;
      if (reach > 0) stroke(pen, branch.path, Math.min(branch.path.total, reach), 0.7, `rgb(${ink} / ${0.36 * light})`);
    }
    if (grown < spec.alive) {
      const tip = pointAt(path, length);
      dot(pen, tip.x, tip.y, 2, `rgb(${ink})`);
    }
  }
}

const within = (box: MyceliumBox, point: MyceliumPoint): boolean =>
  point.x > box.x - 3 && point.x < box.x + box.w + 3 && point.y > box.y - 3 && point.y < box.y + box.h + 3;

function dot(pen: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string): void {
  pen.fillStyle = color;
  pen.beginPath();
  pen.arc(x, y, radius, 0, Math.PI * 2);
  pen.fill();
}

/** The path up to a length. */
function stroke(pen: CanvasRenderingContext2D, path: Path, length: number, width: number, color: string): void {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  const first = path.points[0]!;
  pen.moveTo(first.x, first.y);
  for (let index = 1; index < path.points.length && path.lengths[index]! <= length; index += 1) {
    pen.lineTo(path.points[index]!.x, path.points[index]!.y);
  }
  const end = pointAt(path, length);
  pen.lineTo(end.x, end.y);
  pen.stroke();
}
