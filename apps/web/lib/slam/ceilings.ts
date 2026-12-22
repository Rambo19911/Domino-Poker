import type { ScreenShake } from "./moment";

/** Faster flashing can bring on a seizure. */
const FLASHES = 3;
const FLASHES_IN_MS = 1000;
export const BRIGHTEST_FLASH = 0.42;
const STRONG_SHAKE_EVERY_MS = 6000;

/** How strongly the screen shakes, 1 in full. */
const SHAKE: Readonly<Record<ScreenShake, number>> = { none: 0, light: 0.75, full: 1, strong: 1.25 };

/** What no effect at a table may pass, however many slams follow one another. One for each table. */
export class Ceilings {
  private flashes: readonly number[] = [];
  private strongAt = -Infinity;

  /** Whether a flash may start now; one that may has started. */
  mayFlash(now: number): boolean {
    this.flashes = this.flashes.filter((at) => now - at < FLASHES_IN_MS);
    if (this.flashes.length >= FLASHES) return false;
    this.flashes = [...this.flashes, now];
    return true;
  }

  /** How strongly a slam shakes the screen now: after a strong shake, only lightly for a while. */
  shake(asked: ScreenShake, now: number): number {
    const strong = SHAKE[asked];
    if (now - this.strongAt < STRONG_SHAKE_EVERY_MS) return Math.min(strong, SHAKE.light);
    if (asked === "strong") this.strongAt = now;
    return strong;
  }
}
