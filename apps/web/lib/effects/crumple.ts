/**
 * A sheet of paper that is crumpled into a ball and thrown into a bin. Held, it
 * crumples slowly; let go early, it springs open again. Drawn on a canvas over
 * the window, in window pixels.
 */

export interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface Sheet {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface CrumpleEnds {
  /** Let go in time: the sheet lies flat again. */
  readonly onFlat: () => void;
  /** Past the point of no return: the sheet is a ball on its way. */
  readonly onGone: () => void;
  /** The ball is in the bin. */
  readonly onBinned: () => void;
}

/** A corner of a facet: where it is on the flat sheet, and where in the ball. */
interface Corner {
  readonly u: number;
  readonly v: number;
  readonly ballX: number;
  readonly ballY: number;
  readonly ballZ: number;
  readonly buckle: number;
  /** 1 in the middle of the sheet, 0 at its corners: the corners go first. */
  readonly depth: number;
  x: number;
  y: number;
  z: number;
}

type Facet = readonly [Corner, Corner, Corner];

const COLUMNS = 10;
/** A press shorter than this, in seconds, is a click: it throws the sheet away. */
const CLICK = 0.25;
/** Crumpled further than this, the sheet does not open again. */
const NO_RETURN = 0.68;
const THROW_SECONDS = 0.62;
/** Light from the upper left, towards the one who looks. */
const LIGHT: Vector = [-0.36, -0.56, 0.75];
type Vector = readonly [number, number, number];

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
const smooth = (part: number): number => part * part * (3 - 2 * part);

/** What letting go does: a click and a sheet crumpled too far are gone, the rest opens again. */
export function releaseOf(heldSeconds: number, crumpled: number): "throw" | "open" {
  return heldSeconds < CLICK || crumpled > NO_RETURN ? "throw" : "open";
}

/** The way of a thrown ball, from its start to the bin: up first, then down into it. */
export function throwPath(from: Spot, to: Spot, part: number): Spot {
  const rise = Math.max(60, Math.abs(to.y - from.y) * 0.35);
  const top = Math.min(from.y, to.y) - rise;
  const rest = 1 - part;
  return {
    x: from.x + (to.x - from.x) * part,
    y: rest * rest * from.y + 2 * rest * part * top + part * part * to.y
  };
}

export class Crumple {
  private readonly facets: Facet[];
  private readonly corners: Corner[];
  private readonly radius: number;
  private readonly centre: Spot;
  private crumpled = 0;
  private speed = 0;
  private held = 0;
  private state: "held" | "opening" | "throwing" | "flying" = "held";
  private flight = 0;
  private ball: HTMLCanvasElement | null = null;
  private frame = 0;
  private last = performance.now();

  constructor(
    private readonly pen: CanvasRenderingContext2D,
    private readonly density: number,
    private readonly sheet: Sheet,
    /** The sheet's picture, as large as the sheet. */
    private readonly page: HTMLCanvasElement,
    private readonly bin: () => Spot,
    private readonly ends: CrumpleEnds
  ) {
    this.radius = Math.sqrt(sheet.width * sheet.height) * 0.12;
    this.centre = { x: sheet.left + sheet.width / 2, y: sheet.top + sheet.height / 2 };
    const rows = Math.max(5, Math.round((COLUMNS * sheet.height) / sheet.width));
    const grid = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: COLUMNS + 1 }, (_, column) => this.corner(column, row, rows)));
    this.corners = grid.flat();
    this.facets = grid.slice(1).flatMap((lower, row) =>
      lower.slice(1).flatMap((d, column): Facet[] => {
        const [a, b, c] = [grid[row]![column]!, grid[row]![column + 1]!, lower[column]!];
        return Math.random() < 0.5 ? [[a, b, c], [b, d, c]] : [[a, b, d], [a, d, c]];
      })
    );
    this.frame = requestAnimationFrame(this.tick);
  }

  /** The button is let go. */
  release(): void {
    if (this.state === "held") this.state = releaseOf(this.held, this.crumpled) === "throw" ? "throwing" : "opening";
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
  }

  private corner(column: number, row: number, rows: number): Corner {
    const jitter = (index: number, last: number): number => (index > 0 && index < last ? (Math.random() - 0.5) * 0.7 : 0);
    const u = (column + jitter(column, COLUMNS)) / COLUMNS;
    const v = (row + jitter(row, rows)) / rows;
    const spread = (): number => (Math.random() * 2 - 1) * 0.9;
    const [x, y, z] = [(u - 0.5) * 2 + spread(), (v - 0.5) * 2 + spread(), spread() * 1.4];
    const reach = (this.radius * (0.7 + 0.3 * Math.random())) / (Math.hypot(x, y, z) || 1);
    return {
      u: u * this.sheet.width,
      v: v * this.sheet.height,
      ballX: x * reach,
      ballY: y * reach,
      ballZ: z * reach,
      buckle: Math.random() * 2 - 1,
      depth: 1 - Math.hypot(u - 0.5, v - 0.5) / 0.707,
      x: 0,
      y: 0,
      z: 0
    };
  }

  private readonly tick = (now: number): void => {
    const seconds = clamp((now - this.last) / 1000, 0, 0.033);
    this.last = now;
    this.frame = requestAnimationFrame(this.tick);
    this.pen.setTransform(this.density, 0, 0, this.density, 0, 0);
    this.pen.clearRect(0, 0, this.pen.canvas.width / this.density, this.pen.canvas.height / this.density);
    if (this.state === "flying") this.fly(seconds);
    else this.fold(seconds);
  };

  private fold(seconds: number): void {
    if (this.state === "opening") {
      // Paper springs open and quivers flat.
      this.speed += (-150 * this.crumpled - 12 * this.speed) * seconds;
      this.crumpled += this.speed * seconds;
      if (this.crumpled <= 0) return this.finish(this.ends.onFlat);
    } else {
      this.held += seconds;
      this.crumpled = Math.min(1, this.crumpled + (this.state === "throwing" ? 2.4 : 0.8) * seconds);
      if (this.crumpled >= 1) {
        this.pose();
        this.ball = this.picture();
        this.state = "flying";
        this.ends.onGone();
      }
    }
    this.pose();
    this.drawFacets(this.pen, this.centre);
  }

  private fly(seconds: number): void {
    this.flight += seconds / THROW_SECONDS;
    if (this.flight >= 1 || this.ball === null) return this.finish(this.ends.onBinned);
    const { x, y } = throwPath(this.centre, this.bin(), this.flight);
    const size = this.radius * 2.6 * (1 - 0.72 * smooth(this.flight));
    this.pen.save();
    this.pen.translate(x, y);
    this.pen.rotate(this.flight * 5);
    this.pen.globalAlpha = clamp((1 - this.flight) * 9, 0, 1);
    // Dark paper-shade around it: it flies over a sheet of the same colour.
    this.pen.shadowColor = "rgb(30 20 6 / 0.6)";
    this.pen.shadowBlur = 14 * this.density;
    this.pen.shadowOffsetY = 7 * this.density;
    this.pen.drawImage(this.ball, -size / 2, -size / 2, size, size);
    this.pen.restore();
  }

  private finish(end: () => void): void {
    this.stop();
    this.pen.clearRect(0, 0, this.pen.canvas.width / this.density, this.pen.canvas.height / this.density);
    end();
  }

  /** The ball as a picture of its own: it only turns and shrinks from here on. */
  private picture(): HTMLCanvasElement {
    const side = Math.ceil(this.radius * 2.6);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = side * this.density;
    const pen = canvas.getContext("2d");
    if (pen !== null) {
      pen.scale(this.density, this.density);
      this.drawFacets(pen, { x: side / 2, y: side / 2 });
    }
    return canvas;
  }

  /** Every corner on its way from the flat sheet into the ball; the sheet wrinkles all over before it closes. */
  private pose(): void {
    const { width, height } = this.sheet;
    for (const corner of this.corners) {
      const part = smooth(clamp(this.crumpled * 1.5 - 0.5 * corner.depth, 0, 1));
      const wrinkled = Math.min(1, this.crumpled * 3) * (1 - part);
      const shrunk = 1 - 0.1 * wrinkled;
      const [flatX, flatY] = [(corner.u - width / 2) * shrunk, (corner.v - height / 2) * shrunk];
      corner.x = flatX + (corner.ballX - flatX) * part;
      corner.y = flatY + (corner.ballY - flatY) * part;
      corner.z = corner.ballZ * part + corner.buckle * this.radius * (Math.sin(part * Math.PI) + 0.55 * wrinkled);
    }
  }

  private drawFacets(pen: CanvasRenderingContext2D, at: Spot): void {
    pen.save();
    pen.translate(at.x, at.y);
    const height = ([a, b, c]: Facet): number => a.z + b.z + c.z;
    this.facets.sort((one, other) => height(one) - height(other));
    for (const facet of this.facets) this.drawFacet(pen, facet);
    pen.restore();
  }

  /** A facet with its piece of the page on it, lighter or darker by how it lies to the light. */
  private drawFacet(pen: CanvasRenderingContext2D, [a, b, c]: Facet): void {
    const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, c.x - a.x, c.y - a.y];
    const area = ux * vy - vx * uy;
    if (Math.abs(area) < 1) return;
    const [middleX, middleY] = [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3];
    // A little larger than it is, so no seam shows between facets.
    const grown = 1 + 1.6 / Math.sqrt(Math.abs(area));
    pen.save();
    pen.beginPath();
    for (const corner of [a, b, c]) pen.lineTo(middleX + (corner.x - middleX) * grown, middleY + (corner.y - middleY) * grown);
    pen.closePath();
    pen.fillStyle = "#e6dcc4";
    pen.fill();
    const shade = brightness(a, b, c);
    pen.save();
    if (area > 0) {
      pen.clip();
      const [u1, v1, u2, v2] = [b.u - a.u, b.v - a.v, c.u - a.u, c.v - a.v];
      const whole = u1 * v2 - u2 * v1;
      const [m11, m12, m21, m22] = [(ux * v2 - vx * v1) / whole, (uy * v2 - vy * v1) / whole, (vx * u1 - ux * u2) / whole, (vy * u1 - uy * u2) / whole];
      pen.transform(m11, m12, m21, m22, a.x - m11 * a.u - m21 * a.v, a.y - m12 * a.u - m22 * a.v);
      pen.drawImage(this.page, 0, 0, this.sheet.width, this.sheet.height);
    }
    pen.restore();
    pen.fillStyle = shade < 0 ? `rgb(42 30 12 / ${Math.min(0.62, -shade * 0.9)})` : `rgb(255 255 255 / ${Math.min(0.5, shade * 1.6)})`;
    pen.fill();
    pen.restore();
  }
}

/** How much more light a facet gets than the flat sheet. */
function brightness(a: Corner, b: Corner, c: Corner): number {
  const u: Vector = [b.x - a.x, b.y - a.y, b.z - a.z];
  const v: Vector = [c.x - a.x, c.y - a.y, c.z - a.z];
  const normal: Vector = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const facing = normal[2] < 0 ? -1 : 1;
  const lit = normal.reduce((sum, value, index) => sum + value * facing * LIGHT[index]!, 0);
  return lit / Math.hypot(...normal) - LIGHT[2];
}
