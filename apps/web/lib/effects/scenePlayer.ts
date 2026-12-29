/** `whole`: it was seen to its end. `cut`: it was ended before, and what it ends in is there at once. */
export type SceneEnd = "whole" | "cut";

/**
 * Plays a scene whose pictures depend on nothing but the time. The time is the page's clock, not the pictures that were
 * drawn: after a jam it is where its sound is. It ends once, whatever ends it, and leaves neither a timer nor a listener;
 * a hidden tab, a window of another size and a picture that can not be drawn end it too.
 */
export class ScenePlayer {
  private frame = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private began = 0;
  private isOn = false;

  /** `lasts` and the time `draw` is given are in seconds. */
  constructor(
    private readonly draw: (time: number) => void,
    private readonly lasts: number,
    private readonly onEnd: (end: SceneEnd) => void
  ) {}

  /** Once: it ends for good. */
  play(): void {
    this.isOn = true;
    if (document.hidden) return this.end();
    document.addEventListener("visibilitychange", this.end);
    window.addEventListener("resize", this.end);
    // Where no pictures come any more it still is over on time.
    this.timer = setTimeout(() => this.finish("whole"), this.lasts * 1_000);
    this.began = performance.now();
    this.show();
  }

  /** At once, in the state it ends in. Not a moment after it is over: then it does nothing. */
  readonly end = (): void => this.finish("cut");

  private readonly show = (): void => {
    const time = (performance.now() - this.began) / 1_000;
    if (time >= this.lasts) return this.finish("whole");
    try {
      this.draw(time);
    } catch (error) {
      console.error("A scene could not be drawn", error);
      return this.end();
    }
    this.frame = requestAnimationFrame(this.show);
  };

  private finish(end: SceneEnd): void {
    if (!this.isOn) return;
    this.isOn = false;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    document.removeEventListener("visibilitychange", this.end);
    window.removeEventListener("resize", this.end);
    this.onEnd(end);
  }
}
