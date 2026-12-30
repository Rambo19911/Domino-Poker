import { Air } from "./air";
import { Board } from "./board";
import type { Ceilings } from "./ceilings";
import { BEFORE_MS, type Light, type SlamFx, type SlamStage } from "./effects/slamFx";
import { Flash, SEEN } from "./flash";
import type { SlamMoment } from "./moment";
import { drawMarks, type Make, type Particle, type Pen, type Random } from "./particles";
import type { Point } from "./geometry";
import { SlamSound } from "./sound";
import type { Place, TableTiles } from "./tableTiles";
import { flightOf, glide, thrown, type Start } from "./throw";

/** The spring steps are never longer: a slow computer sees the same slam in fewer pictures. */
export const STEP_MS = 8;
/** What a tile does that only knocks on the table. */
const KNOCK = { ms: 120, by: 0.04, dust: 14, density: 0.08, life: 0.45 };
/** The short light that is left for who wants less motion: how bright, and how fast it goes. */
const CALM = { flash: 0.15, light: 0.6, fade: 3.2 };
/** What is still in the air when the trick is taken off the table is gone after this long. */
const BURN_OUT_MS = 700;
/** How fast the table gets dark and light again: the part of the way it goes in a second, at first. */
const SHADE_SPEED = 9;
/** Of what flies on a computer, so much on a phone. */
export const PHONE_SHARE = 0.5;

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
  /** The tile that it turns up (`tileKey`). */
  readonly hit?: string | undefined;
  /** Where the tile comes from; null: from its own place. */
  readonly from: Place | null;
  /** Less motion is asked for: a short light is all there is. */
  readonly calm: boolean;
  /** The player wants no shaken screen; all the rest stays. */
  readonly steady: boolean;
}

/** One tile's effect, from its throw to the last spark. */
export class SlamShow {
  private readonly board: Board;
  private readonly from: Start;
  private readonly density: number;
  /** Where the canvas is on the screen. */
  private readonly bounds: DOMRect;
  /** Its clock runs from the strike, or from what comes before it, and stops for an instant as the tile hits. */
  private readonly air: Air;
  private readonly flash: Flash;
  /** Null: it is heard as the table's knock. */
  private readonly sound: SlamSound | null;
  /** The time of the world. */
  private now = 0;
  private stopped = 0;
  private struck = false;
  /** What comes before the strike has begun. */
  private begun = false;
  private dark = 0;
  private darkens = 0;
  private strength: number | null = null;
  /** The slammed tile is gone: for how long what it threw up is still seen, in milliseconds; null while it lies there. */
  private left: number | null = null;
  /** What the slam before has left on the table; null once this one strikes. */
  private under: { readonly air: Air; readonly board: Board } | null = null;
  /** How far into its throw the tile is. */
  private flown = 0;
  /** The tile's place slid away under it at `since`: how far beside the way to the new one it was then. */
  private aside: Point & { readonly since: number } = { x: 0, y: 0, since: 0 };

  constructor(
    private readonly screen: SlamScreen,
    private readonly input: SlamInput,
    private readonly ceilings: Ceilings,
    random: Random
  ) {
    const { canvas, flash } = screen;
    this.air = new Air(random);
    this.flash = new Flash(flash, ceilings);
    const sounds = input.slam?.fx.sounds;
    this.sound = sounds === undefined ? null : new SlamSound(sounds);
    canvas.dataset.on = flash.dataset.on = "";
    this.bounds = canvas.getBoundingClientRect();
    this.density = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(this.bounds.width * this.density);
    canvas.height = Math.round(this.bounds.height * this.density);
    this.board = new Board(input.table, input.landing, input.calm ? null : (input.slam?.moment.reach ?? null), input.calm ? undefined : input.hit);
    this.from = this.board.startAt(input.from);
  }

  /** Tiles of its own effect are up, and not only a knock: no plain tile ends it. */
  get isSlam(): boolean {
    return this.input.slam !== null;
  }

  get hasStruck(): boolean {
    return this.struck;
  }

  /** The tile `at` ms into its throw. */
  fly(at: number, now: number): void {
    const { slam } = this.input;
    if (slam === null || this.struck) return;
    this.now = now;
    this.flown = at;
    if (!this.begun && at >= BEFORE_MS && slam.fx.before !== undefined) {
      this.begun = true;
      this.sound?.before();
      slam.fx.before(this.stage(slam));
    }
    this.hold(slam);
  }

  /** The table was drawn anew, and is not seen yet: what is drawn goes with the slammed tile. False: that has no place there any more, and the show is over. */
  follow(): boolean {
    if (this.left !== null) {
      this.board.lookAgain();
      return true;
    }
    const slid = this.board.follow();
    if (slid === null) return false;
    const { slam } = this.input;
    if (!this.struck && slam !== null) {
      const { x, y } = this.beside(slam);
      this.aside = { x: x - slid.x, y: y - slid.y, since: this.flown };
      this.hold(slam);
    }
    this.draw();
    return true;
  }

  /** The trick was taken off the table with the slammed tile: the tiles are as the table lays them, and what is in the air goes on and fades. False: there is nothing to go on. */
  burnOut(): boolean {
    if (this.input.slam === null || this.input.calm || !this.board.letGo()) return false;
    this.left = BURN_OUT_MS;
    this.sound?.end();
    this.air.letGo();
    this.darkens = 0;
    this.draw();
    return true;
  }

  /** This one has taken over from another slam that has ended: stones that still stood fall back into their tile while this one's is in the air, and the table gets light again as slowly as ever. */
  takeOver({ air, board, dark }: SlamShow): void {
    if (this.struck || air.stones === 0 || !board.handOver()) return;
    air.letGo();
    this.under = { air, board };
    this.dark = dark;
    this.draw();
  }

  strike(now: number): void {
    this.struck = true;
    this.under = null;
    this.now = now;
    const { slam, calm } = this.input;
    if (slam === null) {
      if (!calm) this.scatter(KNOCK.dust, (make) => make.dust({ density: KNOCK.density, life: KNOCK.life }));
      return;
    }
    this.light(slam.fx.light);
    if (!calm) this.hit(slam);
    // Last: one that cannot be drawn is heard as the table's knock.
    this.sound?.strike(calm);
  }

  private hit(slam: NonNullable<SlamInput["slam"]>): void {
    const { fx, moment } = slam;
    this.board.land();
    this.stopped = fx.stop ?? 28 + 46 * moment.power;
    // What was still to come before the strike comes no more.
    this.air.callOff();
    const stage = this.stage(slam);
    stage.scatter(26, () => stage.make.dust());
    fx.strike(stage);
  }

  /** Lets `ms` of the world's time pass. */
  advance(ms: number): void {
    if (!this.isSeen) return;
    this.now += ms;
    this.flash.fade(ms);
    if (this.left !== null) this.left -= ms;
    if (this.stopped > 0) {
      this.stopped -= ms;
      return;
    }
    for (let left = ms; left > 0; left -= STEP_MS) this.step(Math.min(STEP_MS, left));
  }

  /** While its tile only flies there is nothing to draw. */
  private get isSeen(): boolean {
    return this.struck || this.begun || this.under !== null;
  }

  /** Nothing of it is seen any more. */
  get over(): boolean {
    if (!this.struck || !this.flash.isOver) return false;
    const { slam, calm } = this.input;
    if (calm) return slam === null || this.calmLight < SEEN;
    if (this.left !== null) return this.left <= 0;
    if (slam === null && this.air.clock < KNOCK.ms) return false;
    return !this.goesOn && this.board.still;
  }

  /** Something is still drawn over the table, or comes yet. */
  private get goesOn(): boolean {
    return !this.air.isEmpty || this.darkens !== 0 || this.dark >= SEEN;
  }

  draw(): void {
    const { pen, canvas } = this.screen;
    this.flash.draw();
    if (!this.isSeen) return;
    const { slam, calm } = this.input;
    if (calm) {
      if (slam !== null) this.board.light(`${slam.fx.light.color}${hex(this.calmLight)}`);
      return;
    }
    if (this.left !== null) canvas.style.opacity = Math.max(0, this.left / BURN_OUT_MS).toFixed(3);
    else if (slam !== null) this.board.show(this.air.clock);
    else this.board.sizeOf(1 - KNOCK.by * Math.sin(Math.PI * Math.min(1, this.air.clock / KNOCK.ms)));
    if (pen !== null) this.paint(pen, canvas);
  }

  private paint(pen: Pen, canvas: HTMLCanvasElement): void {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    this.board.aim(pen, this.air.clock, this.bounds, this.density);
    if (this.dark >= SEEN) this.board.shade(pen, this.dark, this.bounds);
    if (this.under !== null) this.paintAir(pen, this.under.air, this.under.board);
    this.paintAir(pen, this.air, this.board);
  }

  private paintAir(pen: Pen, air: Air, board: Board): void {
    board.aim(pen, air.clock, this.bounds, this.density);
    board.lights(pen);
    air.draw(pen);
    board.uncover(pen, air.stones);
    for (const mark of air.onTile) board.onSlammed(pen, () => drawMarks(pen, [mark]));
  }

  /** Ends it as it would have ended: every tile in its place, and nothing over the table. */
  end(): void {
    // Longer than it is seen it is only heard where nothing took it away.
    if (!this.over) this.sound?.end();
    const { canvas, flash } = this.screen;
    this.board.putBack();
    // Gives the picture's memory back too.
    canvas.width = canvas.height = 0;
    canvas.removeAttribute("style");
    flash.removeAttribute("style");
    delete canvas.dataset.on;
    delete flash.dataset.on;
  }

  private hold({ fx, moment }: NonNullable<SlamInput["slam"]>): void {
    const pose = thrown(this.flown, { from: this.from, power: moment.power, air: fx.air ?? 0 });
    const { x, y } = this.beside({ fx, moment });
    this.board.hold({ ...pose, x: pose.x + x, y: pose.y + y });
  }

  /** How far the tile still is from its way to the place that slid: none is left at the strike. */
  private beside({ fx }: NonNullable<SlamInput["slam"]>): Point {
    const { x, y, since } = this.aside;
    const left = glide(this.flown, since, flightOf(fx.air ?? 0));
    return { x: x * left, y: y * left };
  }

  private get calmLight(): number {
    return CALM.light * Math.exp((-CALM.fade * this.air.clock) / 1000);
  }

  /** What an effect can do to this table. */
  private stage({ moment }: { readonly moment: SlamMoment }): SlamStage {
    const byPower = 0.55 + 0.6 * moment.power;
    return {
      make: this.air.make,
      power: moment.power,
      lying: this.board.lying,
      share: this.share,
      sky: this.board.edges(this.bounds).top,
      tiles: this.board.around().filter(({ inHand }) => !inHand),
      later: (ms, act) => this.air.later(ms, act),
      shake: (strength, aside) => this.board.shake(strength * this.shaken(moment), aside),
      tremble: (strength) => this.board.tremble(strength * moment.power * this.shaken(moment)),
      flash: (light) => this.light(light),
      shade: (part) => void (this.darkens = part),
      pull: (part = 1) => this.board.pull(part * Math.min(1, moment.power)),
      carry: (part) => this.board.carry(part),
      blast: (strength, speed = 1100, lift = 1) => this.blast(strength * moment.power, speed, lift),
      mark: (mark) => this.air.mark(mark),
      hit: () => this.board.hit(),
      scatter: (count, make) => this.scatter(count * byPower, make)
    };
  }

  /** How strongly this slam may shake the screen: asked once, since a strong shake is counted. */
  private shaken({ shake }: SlamMoment): number {
    return (this.strength ??= this.input.steady ? 0 : this.ceilings.shake(shake, this.now));
  }

  private light({ color, brightness }: Light): void {
    const power = Math.min(1, this.input.slam?.moment.power ?? 0);
    this.flash.start({ color, brightness: brightness * (this.input.calm ? CALM.flash : 0.6 * power) }, this.now);
  }

  /** The nearer a tile is, the sooner and the harder it is pushed. */
  private blast(strength: number, speed: number, lift: number): void {
    const { between } = this.air.make;
    for (const { kick, x, y, far, way, takes } of this.board.around()) {
      const part = strength * takes * Math.exp(-way / 430);
      const act = (): void => kick((x / far) * 760 * part, (y / far) * 760 * part, between(-1, 1) * 420 * part, 5.2 * part * lift);
      if (far > 0) this.air.later((way / speed) * 1000, act);
    }
  }

  private scatter(count: number, make: (make: Make) => Particle): void {
    this.air.scatter(count * this.share, () => make(this.air.make));
  }

  private get share(): number {
    return this.input.table.phone ? PHONE_SHARE : 1;
  }

  private step(ms: number): void {
    this.air.step(ms);
    this.under?.air.step(ms);
    const dt = ms / 1000;
    this.dark += (this.darkens - this.dark) * Math.min(1, dt * SHADE_SPEED);
    if (this.left === null) this.board.step(dt);
  }
}

/** An opacity as the end of a colour. */
const hex = (opacity: number): string => Math.round(Math.min(1, opacity) * 255).toString(16).padStart(2, "0");
