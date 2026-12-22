import type { Make, Mark, Particle } from "../particles";

/** What an effect does as its tile hits the table. One file for each effect; everything they share is behind this. */
export interface SlamFx {
  /** How much longer than the others its tile hangs before it comes down, in milliseconds. */
  readonly air?: number;
  /** The flash of its strike. For who wants less motion, a short light in this colour is all there is of the effect. */
  readonly light: { readonly color: string; readonly brightness: number };
  readonly strike: (stage: SlamStage) => void;
}

/** What an effect can do to the table. Sizes are in 1/80 of a tile's width, from the middle of the slammed tile. */
export interface SlamStage {
  readonly make: Make;
  /** `ms` later, unless the effect has ended by then. */
  readonly later: (ms: number, act: () => void) => void;
  readonly shake: (strength: number) => void;
  /** Pushes the tiles the moment reaches away from the slammed one, the nearest first and hardest. `speed`: how far the push gets in a second; `lift`: how high they jump, 1 as usual. */
  readonly blast: (strength: number, speed?: number, lift?: number) => void;
  readonly mark: (mark: Mark) => void;
  /** `count`: at a power of 0.75; more with more power, and half on a phone. */
  readonly scatter: (count: number, make: () => Particle) => void;
}
