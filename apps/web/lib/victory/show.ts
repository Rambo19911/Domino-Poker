import { PICTURE_FADE_MS, soundEffects } from "../audio/soundEffects";
import { Air } from "../slam/air";
import { Ceilings } from "../slam/ceilings";
import { Flash } from "../slam/flash";
import type { Pen, Random } from "../slam/particles";
import { PHONE_SHARE, STEP_MS } from "../slam/show";
import { hushSlam } from "../slam/sound";
import { isSteady, pushCamera, steady, stepCamera, viewOf } from "../slam/springs";
import type { VictoryFx, VictoryStage } from "./effects/victoryFx";

/** What the effects count the avatar's width as. */
const AVATAR = 176;
/** A picture with a side shorter than this is a phone's, or a small one in the store. */
const SMALL = 480;
const PHONE_SHAKE = 0.6;
/** The longest step a slow picture takes: the effect then goes slower, and does not jump. */
const LONGEST_FRAME_MS = 50;

export interface VictoryScreen {
  /** All that shakes. */
  readonly scene: HTMLElement;
  /** The effect goes round this. */
  readonly avatar: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** Null where a canvas cannot be drawn on: the winner is still seen. */
  readonly pen: Pen | null;
  readonly flash: HTMLElement;
}

/** One celebration of a winner, on a canvas of its own. */
export class VictoryShow {
  private readonly air: Air;
  private readonly flash: Flash;
  private readonly ceilings = new Ceilings();
  private readonly camera = steady();
  /** Ends what is heard of it. */
  private readonly quiet = new AbortController();
  private frame: number | null = null;
  private lastFrame = 0;
  /** The time of the world since it began. */
  private now = 0;
  private ended = false;
  /** Of the canvas: its pixels to one of the page's, one unit in the page's pixels, and the avatar's middle. */
  private density = 1;
  private unit = 1;
  private middle = { x: 0, y: 0 };
  private size = { width: 0, height: 0 };

  /** `isSteady`: the player wants no shaken screen; all the rest stays. */
  constructor(
    private readonly screen: VictoryScreen,
    private readonly fx: VictoryFx,
    private readonly isSteady: boolean,
    random: Random = Math.random
  ) {
    this.air = new Air(random);
    this.flash = new Flash(screen.flash, this.ceilings);
    this.fit();
    fx.begin(this.stage());
  }

  /** Measures the screen: it may have been turned since. */
  fit(): void {
    const { canvas, avatar } = this.screen;
    // Without what shakes them.
    const { width, height } = { width: canvas.offsetWidth, height: canvas.offsetHeight };
    const [ground, face] = [canvas.getBoundingClientRect(), avatar.getBoundingClientRect()];
    this.size = { width, height };
    this.density = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * this.density);
    canvas.height = Math.round(height * this.density);
    this.unit = face.width / AVATAR || 1;
    this.middle = { x: face.left + face.width / 2 - ground.left, y: face.top + face.height / 2 - ground.top };
  }

  play(): void {
    void this.fx.load?.();
    this.sound();
    this.lastFrame = performance.now();
    this.frame = requestAnimationFrame(this.onFrame);
  }

  /** Its fullest moment as one picture that does not move. */
  async still(): Promise<void> {
    await this.fx.load?.();
    if (this.ended) return;
    this.advance(this.fx.stillAt);
    this.paint();
  }

  /** Lets `ms` of the world's time pass. */
  advance(ms: number): void {
    for (let left = ms; left > 0; left -= STEP_MS) {
      const step = Math.min(STEP_MS, left);
      this.now += step;
      this.air.step(step * this.fx.pace);
      stepCamera(this.camera, step / 1000);
    }
    this.flash.fade(ms);
  }

  /** It is not heard any more, whatever is still seen of it. */
  hush(): void {
    this.quiet.abort();
  }

  end(): void {
    this.hush();
    this.clear();
  }

  private sound(): void {
    const { sounds } = this.fx;
    if (sounds === undefined) return;
    hushSlam();
    const { signal } = this.quiet;
    for (const { name, at } of sounds) soundEffects.play(name, { after: at, signal, fade: PICTURE_FADE_MS });
    // Its picture stands still in a hidden page, and the sound would run on without it.
    const look = (): void => {
      if (document.hidden) this.hush();
    };
    document.addEventListener("visibilitychange", look, { signal });
  }

  private clear(): void {
    this.ended = true;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    const { canvas, flash, scene } = this.screen;
    // Gives the picture's memory back too.
    canvas.width = canvas.height = 0;
    flash.removeAttribute("style");
    scene.style.removeProperty("transform");
  }

  private readonly onFrame = (): void => {
    const at = performance.now();
    this.advance(Math.min(LONGEST_FRAME_MS, at - this.lastFrame));
    this.lastFrame = at;
    this.paint();
    this.flash.draw();
    this.shake();
    if (this.air.isEmpty && this.flash.isOver && isSteady(this.camera)) this.clear();
    else this.frame = requestAnimationFrame(this.onFrame);
  };

  private shake(): void {
    const { x, y, turn, scale } = viewOf(this.camera, this.now);
    this.screen.scene.style.transform = isSteady(this.camera) ? "" : `translate(${x * this.unit}px, ${y * this.unit}px) rotate(${turn}deg) scale(${scale})`;
  }

  private paint(): void {
    const { pen, canvas } = this.screen;
    if (pen === null) return;
    const scale = this.density * this.unit;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(scale, 0, 0, scale, this.middle.x * this.density, this.middle.y * this.density);
    this.air.draw(pen);
  }

  private stage(): VictoryStage {
    const { air, unit, middle, size, fx } = this;
    const small = Math.min(size.width, size.height) < SMALL;
    const strength = this.isSteady ? 0 : this.ceilings.shake("light", 0) * (small ? PHONE_SHAKE : 1);
    return {
      make: air.make,
      edges: { left: -middle.x / unit, right: (size.width - middle.x) / unit, top: -middle.y / unit, bottom: (size.height - middle.y) / unit },
      now: () => air.clock,
      endsAt: fx.ms * fx.pace,
      later: (ms, act) => air.later(ms, act),
      mark: (mark) => air.mark(mark),
      flash: (light) => this.flash.start(light, this.now),
      shake: (by) => pushCamera(this.camera, by * strength, 0, 1),
      scatter: (count, make) => {
        const of = Math.round(count * (small ? PHONE_SHARE : 1));
        let nth = 0;
        air.scatter(of, () => make(nth++, of));
      }
    };
  }
}
