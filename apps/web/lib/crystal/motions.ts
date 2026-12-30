import { forever, plays, timed, type TimedFrame } from "./motion";

/** One moment made of hundreds of motions: all of them are counted from its first one, also those that are made later. */
export class Motions {
  private first: Animation | undefined;
  private readonly timers: ReturnType<typeof setTimeout>[] = [];

  readonly plays = (...motion: Parameters<typeof plays>): Animation | undefined => this.join(plays(...motion));
  readonly timed = (element: Element, frames: readonly TimedFrame[]): Animation | undefined => this.join(timed(element, frames));
  /** Motion without an end has no part in the times of the moment. */
  readonly lives = forever;

  /**
   * What is only seen later is made later, a part at a time, while something else is looked at: all of it made in one go
   * holds a slow computer up for a second.
   */
  later(ms: number, make: () => void): void {
    this.timers.push(setTimeout(make, ms));
  }

  /** How long the moment has been going on, in milliseconds. */
  get now(): number {
    const [now, from] = [document.timeline?.currentTime, this.first?.startTime];
    return typeof now === "number" && typeof from === "number" ? now - from : 0;
  }

  /** Nothing more is made. */
  stop(): void {
    this.timers.forEach(clearTimeout);
  }

  private join(motion: Animation | undefined): Animation | undefined {
    this.first ??= motion;
    // Until the first picture is drawn it has no time of its own, and those made with it begin with it.
    const from = this.first?.startTime ?? null;
    if (motion !== undefined && from !== null) motion.startTime = from;
    return motion;
  }
}
