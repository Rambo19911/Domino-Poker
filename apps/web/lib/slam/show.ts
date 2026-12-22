import { Board } from "./board";
import { BRIGHTEST_FLASH, type Ceilings } from "./ceilings";
import type { SlamFx, SlamStage } from "./effects/slamFx";
import type { Point } from "./geometry";
import type { SlamMoment } from "./moment";
import { drawAll, makeWith, stepParticle, type Mark, type Particle, type Pen, type Random } from "./particles";
import type { TableTiles } from "./tableTiles";
import { thrown } from "./throw";

/** The spring steps are never longer: a slow computer sees the same slam in fewer pictures. */
const STEP_MS = 8;
/** A flash is a third of what it was after this long. */
const FLASH_MS = 75;
/** What a tile does that only knocks on the table. */
const KNOCK = { ms: 120, by: 0.04, dust: 14, density: 0.08, life: 0.45 };
/** The short light that is left for who wants less motion: how bright, and how fast it goes. */
const CALM = { flash: 0.15, light: 0.6, fade: 3.2 };
const SEEN = 0.01;

/** What an effect is drawn with. */
export interface SlamScreen {
  readonly canvas: HTMLCanvasElement;
  /** Null where a canvas cannot be drawn on: the tiles still move. */
  readonly pen: Pen | null;
  /** Lies over the table and flashes. */
  readonly flash: HTMLElement;
}

export interface SlamInput {
  readonly table: TableTiles;
  /** The slammed tile, in its place. */
  readonly landing: HTMLElement;
  /** Both, or the tile only knocks on the table. */
  readonly slam: { readonly fx: SlamFx; readonly moment: SlamMoment } | null;
  /** Where the tile comes from, in the stage's pixels; null: from its own place. */
  readonly from: Point | null;
  /** Less motion is asked for: a short light is all there is. */
  readonly calm: boolean;
  /** The player wants no shaken screen; all the rest stays. */
  readonly steady: boolean;
}

/** One tile's effect, from its throw to the last spark. */
export class SlamShow {
  private readonly board: Board;
  private readonly from: Point;
  private readonly density: number;
  private readonly corner: Point;
  private readonly queue: { readonly at: number; readonly act: () => void }[] = [];
  private particles: Particle[] = [];
  private marks: Mark[] = [];
  /** The effect's own clock, in milliseconds since the strike: it stops for an instant as the tile hits. */
  private clock = 0;
  private stopped = 0;
  private flashed = 0;
  private struck = false;

  constructor(
    private readonly screen: SlamScreen,
    private readonly input: SlamInput,
    private readonly ceilings: Ceilings,
    private readonly random: Random
  ) {
    const { canvas, flash } = screen;
    canvas.dataset.on = flash.dataset.on = "";
    const { left, top, width, height } = canvas.getBoundingClientRect();
    this.corner = { x: left, y: top };
    this.density = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * this.density);
    canvas.height = Math.round(height * this.density);
    this.board = new Board(input.table, input.landing, input.calm ? null : (input.slam?.moment.reach ?? null));
    this.from = input.from === null ? { x: 0, y: 0 } : this.board.fromLanding(input.from);
  }

  /** The tile `at` ms into its throw. */
  fly(at: number): void {
    const { slam } = this.input;
    if (slam !== null) this.board.hold(thrown(at, { from: this.from, power: slam.moment.power, air: slam.fx.air ?? 0 }));
  }

  strike(now: number): void {
    this.struck = true;
    const { slam, calm, steady } = this.input;
    if (slam === null) {
      if (!calm) this.scatter(KNOCK.dust, (make) => make.dust({ density: KNOCK.density, life: KNOCK.life }));
      return;
    }
    const { fx, moment } = slam;
    this.flash(fx.light, now);
    if (calm) return;
    this.board.land();
    this.stopped = 28 + 46 * moment.power;
    const byPower = 0.55 + 0.6 * moment.power;
    const shaken = steady ? 0 : this.ceilings.shake(moment.shake, now);
    const stage: SlamStage = {
      make: makeWith(this.random),
      later: (ms, act) => void this.queue.push({ at: this.clock + ms, act }),
      shake: (strength) => this.board.shake(strength * shaken),
      blast: (strength, speed = 1100, lift = 1) => this.blast(strength * moment.power, speed, lift),
      mark: (mark) => void this.marks.push(mark),
      scatter: (count, make) => this.scatter(count * byPower, make)
    };
    stage.scatter(26, () => stage.make.dust());
    fx.strike(stage);
  }

  /** Lets `ms` of the world's time pass. */
  advance(ms: number): void {
    if (!this.struck) return;
    this.flashed *= Math.exp(-ms / FLASH_MS);
    if (this.stopped > 0) {
      this.stopped -= ms;
      return;
    }
    for (let left = ms; left > 0; left -= STEP_MS) this.step(Math.min(STEP_MS, left));
  }

  /** Nothing of it is seen any more. */
  get over(): boolean {
    if (!this.struck || this.flashed > SEEN) return false;
    const { slam, calm } = this.input;
    if (calm) return slam === null || this.calmLight < SEEN;
    if (slam === null && this.clock < KNOCK.ms) return false;
    return this.particles.length === 0 && this.marks.length === 0 && this.queue.length === 0 && this.board.still;
  }

  draw(): void {
    const { flash, pen, canvas } = this.screen;
    flash.style.opacity = this.flashed > SEEN ? this.flashed.toFixed(3) : "0";
    if (!this.struck) return;
    const { slam, calm } = this.input;
    if (calm) {
      if (slam !== null) this.board.light(`${slam.fx.light.color}${hex(this.calmLight)}`);
      return;
    }
    if (slam === null) this.board.size(1 - KNOCK.by * Math.sin(Math.PI * Math.min(1, this.clock / KNOCK.ms)));
    else this.board.show(this.clock);
    if (pen === null) return;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    this.board.aim(pen, this.clock, this.corner, this.density);
    drawAll(pen, this.marks, this.particles);
    this.board.uncover(pen);
  }

  /** Ends it as it would have ended: every tile in its place, and nothing over the table. */
  end(): void {
    const { canvas, flash } = this.screen;
    this.board.putBack();
    // Gives the picture's memory back too.
    canvas.width = canvas.height = 0;
    flash.removeAttribute("style");
    delete canvas.dataset.on;
    delete flash.dataset.on;
  }

  private get calmLight(): number {
    return CALM.light * Math.exp((-CALM.fade * this.clock) / 1000);
  }

  private flash({ color, brightness }: SlamFx["light"], now: number): void {
    if (!this.ceilings.mayFlash(now)) return;
    const power = Math.min(1, this.input.slam?.moment.power ?? 0);
    this.flashed = Math.min(BRIGHTEST_FLASH, brightness * (this.input.calm ? CALM.flash : 0.6 * power));
    this.screen.flash.style.background = color;
  }

  /** The nearer a tile is, the sooner and the harder it is pushed. */
  private blast(strength: number, speed: number, lift: number): void {
    const { between } = makeWith(this.random);
    for (const { push, x, y, far, takes } of this.board.around()) {
      const part = strength * takes * Math.exp(-far / 430);
      const act = (): void => push((x / far) * 760 * part, (y / far) * 760 * part, between(-1, 1) * 420 * part, 5.2 * part * lift);
      if (far > 0) this.queue.push({ at: this.clock + (far / speed) * 1000, act });
    }
  }

  private scatter(count: number, make: (make: ReturnType<typeof makeWith>) => Particle): void {
    const maker = makeWith(this.random);
    const all = Math.round(count * (this.input.table.phone ? 0.5 : 1));
    for (let made = 0; made < all; made++) this.particles.push(make(maker));
  }

  private step(ms: number): void {
    this.clock += ms;
    const due = this.queue.filter(({ at }) => at <= this.clock);
    if (due.length > 0) this.queue.splice(0, Infinity, ...this.queue.filter(({ at }) => at > this.clock));
    for (const { act } of due) act();
    const dt = ms / 1000;
    this.board.step(dt);
    for (const particle of this.particles) stepParticle(particle, dt);
    for (const mark of this.marks) mark.age += dt;
    this.particles = this.particles.filter(({ age, life }) => age < life);
    this.marks = this.marks.filter(({ age, life }) => age < life);
  }
}

/** An opacity as the end of a colour. */
const hex = (opacity: number): string => Math.round(Math.min(1, opacity) * 255).toString(16).padStart(2, "0");
