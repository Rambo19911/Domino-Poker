import type { BonusSound } from "../../audio/effectFiles";
import type { Light } from "../../slam/effects/slamFx";
import type { Make, Mark, Particle } from "../../slam/particles";

/** How long every winner is shown: long enough to be enjoyed. A cup's table goes back to the cup 15 s after its match, and its result has to be read in what is left. */
export const SHOWN_MS = 5_500;

/** How a match's winner is celebrated. One file for each effect; everything they share is behind this. */
export interface VictoryFx {
  /** The stylesheet knows it by this name too (`data-effect`): how dark it gets round the winner. */
  readonly id: string;
  /** How long the winner is shown, in milliseconds. The effect fills all of it, and is going out as it ends. */
  readonly ms: number;
  /** How much faster than the world's the effect's own clock runs. */
  readonly pace: number;
  /** The fullest moment of it, in the world's milliseconds: the still picture for who wants less motion. */
  readonly stillAt: number;
  /** Gets the pictures it is drawn with. */
  readonly load?: () => Promise<void>;
  readonly begin: (stage: VictoryStage) => void;
  /** Heard in place of the table's sound for a winner, each `at` milliseconds after the effect begins. Missing: the table's is heard. The still picture has none. */
  readonly sounds?: readonly { readonly name: BonusSound; readonly at: number }[];
}

/** What an effect has to do with. Sizes are in 1/176 of the avatar's width, from its middle. */
export interface VictoryStage {
  readonly make: Make;
  /** How far the picture reaches to each side. */
  readonly edges: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
  /** The effect's clock, in milliseconds, and when the winner has been shown. */
  readonly now: () => number;
  readonly endsAt: number;
  /** `ms` later, unless it has ended by then. */
  readonly later: (ms: number, act: () => void) => void;
  readonly mark: (mark: Mark) => void;
  readonly flash: (light: Light) => void;
  readonly shake: (strength: number) => void;
  /** Half as many on a small screen. */
  readonly scatter: (count: number, make: (nth: number, of: number) => Particle) => void;
}
