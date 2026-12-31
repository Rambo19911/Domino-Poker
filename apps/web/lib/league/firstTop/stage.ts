import type { Pen } from "../../slam/particles";
import { screenShake } from "../../tableEffects";
import { drawBefore, drawBehind } from "./draw";
import { framesOf, lookAt, MOMENTS, placesIn, sideOfMedal, type PartName, type Places } from "./moments";

/** The scene on the page: its pictures and words are parts of it (`data-part`), and its light two canvases (`data-light`). */

/** Sharper than this nobody sees the light. */
const MOST_DENSE = 1.5;

interface Part {
  readonly name: PartName;
  readonly element: HTMLElement;
}

export class TopStage {
  private readonly parts: readonly Part[];
  private readonly behind: HTMLCanvasElement;
  private readonly before: HTMLCanvasElement;
  private places: Places = placesIn(0, 0);

  constructor(private readonly page: HTMLElement) {
    this.parts = [...page.querySelectorAll<HTMLElement>("[data-part]")].map((element) => ({ name: element.dataset.part as PartName, element }));
    const [behind, before] = page.querySelectorAll<HTMLCanvasElement>("[data-light]");
    [this.behind, this.before] = [behind!, before!];
  }

  /**
   * Has all ready, with the medal of the film, and begins now. The browser moves the parts by itself, also while the page is busy;
   * the light is drawn by what is given back. `sheet`: the pieces that fly.
   */
  open(sheet: CanvasImageSource): (time: number) => void {
    this.measure(true);
    const [behind, before] = [this.behind, this.before].map((canvas) => this.penOf(canvas));
    const motions = this.parts.flatMap(({ name, element }) =>
      name === "shaken" && !screenShake.on() ? [] : [element.animate(framesOf(name, this.places, true).map((frame) => ({ ...frame })), { duration: MOMENTS.end * 1_000, fill: "both" })]
    );
    // That took a moment, and all of them have one clock with the light.
    const began = performance.now();
    for (const motion of motions) motion.startTime = began;
    return (time) => {
      if (behind) drawBehind(behind, time, this.places);
      if (before) drawBefore(before, time, this.places, sheet);
    };
  }

  /** All of it stands as it ends, and as large as the page is now. */
  rest(): void {
    this.measure(false);
    for (const { name, element } of this.parts) {
      element.style.transform = lookAt(name, MOMENTS.end, this.places, false).transform;
      for (const motion of element.getAnimations()) motion.cancel();
    }
    const pen = this.penOf(this.behind);
    if (pen) drawBehind(pen, MOMENTS.end, this.places);
    // Nothing flies any more.
    Object.assign(this.before, { width: 0, height: 0 });
  }

  private measure(film: boolean): void {
    const { page } = this;
    this.places = placesIn(page.clientWidth, page.clientHeight);
    const { stand, trophy, medal } = this.places;
    const sizes = { stand: stand.wide, trophy: trophy.side, struck: sideOfMedal(this.places, film), medal, foot: stand.y + stand.high };
    for (const [name, size] of Object.entries(sizes)) page.style.setProperty(`--${name}`, `${size}px`);
  }

  private penOf(canvas: HTMLCanvasElement): Pen | null {
    const { wide, high } = this.places;
    const density = Math.min(window.devicePixelRatio || 1, MOST_DENSE);
    Object.assign(canvas, { width: Math.round(wide * density), height: Math.round(high * density) });
    const pen = canvas.getContext("2d");
    pen?.scale(density, density);
    return pen;
  }
}
