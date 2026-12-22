/**
 * A strip of indicator paper: each typed character falls on its end as a drop,
 * the wet front creeps along the fibres, and the colour it settles on, from red
 * to blue-green, tells how strong the password is. It draws only while
 * something moves.
 */

/** The strip on its canvas: the drops fall through the room above it. */
export const DROP_ROOM = 12;
export const STRIP_HEIGHT = 16;

const CELLS = 128;
const LANES = 12;
/** How long after the last change the paper may still be drying, in seconds. */
const DRYING = 2.6;
/** Where the drops land, from the strip's left end. */
const SPOT = 8;

/** The indicator's scale: the share of the full strength, and its colour. */
const SCALE: readonly (readonly [share: number, r: number, g: number, b: number])[] = [
  [0, 255, 86, 80],
  [0.3, 255, 146, 62],
  [0.5, 244, 208, 78],
  [0.7, 128, 218, 112],
  [0.9, 62, 222, 184],
  [1, 48, 206, 206]
];

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

export function litmusColor(share: number): readonly [number, number, number] {
  const at = clamp(share, 0, 1);
  const next = SCALE.findIndex(([stop], index) => index > 0 && stop >= at);
  const [from, to] = [SCALE[next - 1]!, SCALE[next]!];
  const part = (at - from[0]) / (to[0] - from[0]);
  const mix = (index: 1 | 2 | 3): number => Math.round(from[index] + (to[index] - from[index]) * part);
  return [mix(1), mix(2), mix(3)];
}

/** How far the wet front goes for a password this strong: the first character already leaves a mark. */
export function reach(share: number): number {
  return share <= 0 ? 0 : 0.06 + 0.94 * clamp(share, 0, 1);
}

export class Litmus {
  private width = 0;
  private density = 1;
  /** Where the front is to be, and the colour of the liquid at the source. */
  private target = 0;
  private share = 0;
  private source = 0;
  /** Liquid standing on the paper, not drunk yet. */
  private pool = 0;
  private bead = 0;
  private drops: { y: number; v: number }[] = [];
  private readonly front = new Float32Array(LANES);
  private readonly hue = new Float32Array(CELLS);
  private readonly wet = new Float32Array(CELLS * LANES);
  /** The paper itself: every lane drinks unevenly along its length. */
  private readonly fibre = Float32Array.from({ length: LANES * 48 }, () => 0.35 + Math.random() * 1.3);
  private readonly stain = document.createElement("canvas");
  private readonly paper = document.createElement("canvas");
  private frame = 0;
  private last = 0;
  private awake = 0;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly pen: CanvasRenderingContext2D
  ) {
    this.stain.width = CELLS;
    this.stain.height = LANES;
  }

  /** Null where a canvas cannot be drawn on. */
  static on(canvas: HTMLCanvasElement): Litmus | null {
    const pen = canvas.getContext("2d");
    return pen === null ? null : new Litmus(canvas, pen);
  }

  resize(width: number, density: number): void {
    if (width === this.width && density === this.density) return;
    this.width = width;
    this.density = density;
    this.canvas.width = Math.round(width * density);
    this.canvas.height = Math.round((DROP_ROOM + STRIP_HEIGHT) * density);
    this.weave();
    this.draw();
  }

  /** The password's strength after a change that added this many characters. */
  show(share: number, typed: number): void {
    this.aim(share);
    if (typed > 0) for (let index = 0; index < Math.min(3, typed); index += 1) this.drops.push({ y: -DROP_ROOM - index * 7, v: 110 });
    else this.pool = Math.min(this.pool, Math.max(0, this.target - this.reached()));
    this.awake = DRYING;
    if (this.frame === 0) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  /** The same end without the way to it. */
  settle(share: number): void {
    this.aim(share);
    this.front.fill(this.target);
    this.hue.fill(share);
    this.wet.fill(0);
    this.source = share;
    this.draw();
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private aim(share: number): void {
    this.share = share;
    this.target = reach(share);
  }

  private reached(): number {
    return this.front.reduce((sum, lane) => sum + lane, 0) / LANES;
  }

  private readonly tick = (now: number): void => {
    const seconds = clamp((now - this.last) / 1000, 0, 0.033);
    this.last = now;
    this.awake -= seconds;
    this.step(seconds);
    this.draw();
    const busy = this.awake > 0 || this.pool > 1e-4 || this.drops.length > 0;
    this.frame = busy ? requestAnimationFrame(this.tick) : 0;
  };

  private step(seconds: number): void {
    this.fall(seconds);
    const moved = this.creep(seconds);
    this.source += (this.share - this.source) * Math.min(1, seconds * 16);
    this.dye(moved, seconds);
    this.dry(moved, seconds);
  }

  /** A drop that lands is what the paper drinks from. */
  private fall(seconds: number): void {
    for (const drop of this.drops) {
      drop.v += 1300 * seconds;
      drop.y += drop.v * seconds;
    }
    const falling = this.drops.filter((drop) => drop.y < STRIP_HEIGHT / 2 - 2);
    if (falling.length < this.drops.length) {
      this.pool = Math.max(0, this.target - this.reached());
      this.bead = Math.max(this.bead, 0.75);
    }
    this.drops = falling;
    this.bead += ((this.pool > 1e-4 ? 0.4 + 3 * this.pool : 0) - this.bead) * Math.min(1, seconds * 9);
  }

  /** The front goes on while there is liquid, slower the longer the way, and back as letters are deleted. */
  private creep(seconds: number): number {
    const reached = this.reached();
    let moved = 0;
    if (this.pool > 1e-4) {
      moved = Math.min(this.pool, (0.42 / (reached + 0.05)) * seconds);
      this.pool -= moved;
    } else if (reached > this.target + 1e-4) {
      moved = -Math.min(reached - this.target, (0.25 + 2.4 * (reached - this.target)) * seconds);
    }
    if (moved === 0) return 0;
    const drinks = Array.from(this.front, (lane, index) => this.permeability(index, lane));
    const total = drinks.reduce((sum, value) => sum + value, 0);
    const pull = Math.min(0.45, 3 * Math.abs(moved));
    const before = Float32Array.from(this.front);
    for (let lane = 0; lane < LANES; lane += 1) {
      const sides = before[Math.max(0, lane - 1)]! + before[Math.min(LANES - 1, lane + 1)]! - 2 * before[lane]!;
      this.front[lane] = clamp(before[lane]! + (moved * drinks[lane]! * LANES) / total + pull * sides, 0, 1.03);
    }
    if (this.target === 0 && this.reached() < 0.006) this.front.fill(0);
    return moved;
  }

  private permeability(lane: number, at: number): number {
    const place = clamp(at, 0, 1) * 46;
    const index = Math.floor(place);
    const part = place - index;
    return this.fibre[lane * 48 + index]! * (1 - part) + this.fibre[lane * 48 + index + 1]! * part;
  }

  /** The colour is carried along with the liquid, then evens out over the wet length. */
  private dye(moved: number, seconds: number): void {
    const { hue } = this;
    if (moved > 0) {
      for (let cell = CELLS - 1; cell >= 0; cell -= 1) {
        const from = cell - moved * CELLS;
        const index = Math.floor(from);
        const part = from - index;
        const near = index < 0 ? this.source : hue[index]!;
        hue[cell] = index < -1 ? this.source : near * (1 - part) + hue[Math.min(CELLS - 1, index + 1)]! * part;
      }
    }
    const length = Math.min(CELLS, Math.ceil(Math.max(...this.front) * CELLS));
    const spread = 0.3 * CELLS * CELLS * seconds;
    const rounds = Math.ceil(spread / 0.4);
    for (let round = 0; round < rounds; round += 1) {
      let left = this.source;
      for (let cell = 0; cell < length; cell += 1) {
        const own = hue[cell]!;
        hue[cell] = own + (spread / rounds) * (left + (cell + 1 < length ? hue[cell + 1]! : own) - 2 * own);
        left = own;
      }
    }
  }

  private dry(moved: number, seconds: number): void {
    for (let lane = 0; lane < LANES; lane += 1) {
      for (let cell = 0; cell < CELLS; cell += 1) {
        const at = lane * CELLS + cell;
        const covered = this.front[lane]! * CELLS > cell;
        this.wet[at] = covered && moved > 0 ? Math.min(1, this.wet[at]! + seconds * 14) : Math.max(0, this.wet[at]! - seconds * 0.6);
      }
    }
  }

  /** The paper's own fibres, light and dark, drawn once for a size. */
  private weave(): void {
    this.paper.width = this.canvas.width;
    this.paper.height = Math.round(STRIP_HEIGHT * this.density);
    const pen = this.paper.getContext("2d");
    if (pen === null) return;
    pen.scale(this.density, this.density);
    pen.lineCap = "round";
    for (let index = 0; index < this.width * 2.2; index += 1) {
      const [x, y] = [Math.random() * this.width, Math.random() * STRIP_HEIGHT];
      const [turn, length] = [(Math.random() - 0.5) * 1.2, 2.5 + Math.random() * 9];
      pen.strokeStyle = Math.random() < 0.55 ? `rgb(255 255 255 / ${0.03 + Math.random() * 0.08})` : `rgb(0 0 0 / ${0.06 + Math.random() * 0.14})`;
      pen.lineWidth = 0.3 + Math.random() * 0.45;
      pen.beginPath();
      pen.moveTo(x, y);
      pen.lineTo(x + Math.cos(turn) * length, y + Math.sin(turn) * length);
      pen.stroke();
    }
  }

  private draw(): void {
    const { pen, width } = this;
    if (width === 0) return;
    pen.setTransform(this.density, 0, 0, this.density, 0, 0);
    pen.clearRect(0, 0, width, DROP_ROOM + STRIP_HEIGHT);
    pen.translate(0, DROP_ROOM);
    pen.save();
    pen.beginPath();
    pen.roundRect(0, 0, width, STRIP_HEIGHT, 5);
    pen.fillStyle = "rgb(236 237 238 / 0.13)";
    pen.fill();
    pen.clip();
    this.drawStain();
    pen.drawImage(this.paper, 0, 0, width, STRIP_HEIGHT);
    pen.fillStyle = "rgb(255 255 255 / 0.16)";
    pen.fillRect(0, 0, width, 1);
    pen.restore();
    this.drawLiquid();
  }

  /** One dot to a cell, drawn large: the front's edge is smoothed as it is stretched. */
  private drawStain(): void {
    const pen = this.stain.getContext("2d");
    if (pen === null) return;
    const picture = pen.createImageData(CELLS, LANES);
    for (let lane = 0; lane < LANES; lane += 1) {
      const end = this.front[lane]! * CELLS;
      for (let cell = 0; cell < CELLS; cell += 1) {
        const covered = clamp(end - cell, 0, 1);
        if (covered === 0) continue;
        const wet = this.wet[lane * CELLS + cell]!;
        const rim = Math.exp(-Math.max(0, end - cell - 1) / 2.1);
        const at = (lane * CELLS + cell) * 4;
        const [r, g, b] = litmusColor(this.hue[cell]!);
        [picture.data[at], picture.data[at + 1], picture.data[at + 2]] = [r, g, b];
        picture.data[at + 3] = 255 * covered * Math.min(1, 0.72 + 0.14 * wet + 0.2 * rim);
      }
    }
    pen.putImageData(picture, 0, 0);
    this.pen.drawImage(this.stain, 0, 0, this.width, STRIP_HEIGHT);
  }

  private drawLiquid(): void {
    const { pen } = this;
    if (this.bead > 0.03) {
      const radius = 1.5 + 3 * Math.sqrt(Math.min(1.5, this.bead));
      pen.globalAlpha = Math.min(1, this.bead * 3);
      pen.beginPath();
      pen.arc(SPOT, STRIP_HEIGHT / 2, radius, 0, 7);
      pen.fillStyle = "rgb(255 255 255 / 0.28)";
      pen.fill();
      pen.strokeStyle = "rgb(255 255 255 / 0.55)";
      pen.lineWidth = 0.7;
      pen.stroke();
      pen.globalAlpha = 1;
    }
    pen.fillStyle = "rgb(225 245 242 / 0.85)";
    for (const { y } of this.drops) {
      pen.beginPath();
      pen.moveTo(SPOT, y - 4.6);
      pen.quadraticCurveTo(SPOT + 3.4, y + 0.6, SPOT, y + 2.6);
      pen.quadraticCurveTo(SPOT - 3.4, y + 0.6, SPOT, y - 4.6);
      pen.fill();
    }
  }
}
