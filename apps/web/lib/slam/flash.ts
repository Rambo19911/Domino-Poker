import { BRIGHTEST_FLASH, type Ceilings } from "./ceilings";
import type { Light } from "./effects/slamFx";

/** A flash is a third of what it was after this long. */
const FADES_MS = 75;
export const SEEN = 0.01;

/** The flash over the whole picture, never oftener or brighter than is safe. */
export class Flash {
  private seen = 0;

  constructor(
    private readonly element: HTMLElement,
    private readonly ceilings: Ceilings
  ) {}

  get isOver(): boolean {
    return this.seen <= SEEN;
  }

  start({ color, brightness }: Light, now: number): void {
    if (!this.ceilings.mayFlash(now)) return;
    this.seen = Math.min(BRIGHTEST_FLASH, brightness);
    this.element.style.background = color;
  }

  fade(ms: number): void {
    this.seen *= Math.exp(-ms / FADES_MS);
  }

  draw(): void {
    this.element.style.opacity = this.isOver ? "0" : this.seen.toFixed(3);
  }
}
