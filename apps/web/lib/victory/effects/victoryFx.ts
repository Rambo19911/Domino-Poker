import type { BonusSound } from "../../audio/effectFiles";
import type { Light } from "../../slam/effects/slamFx";
import type { Make, Mark, Particle } from "../../slam/particles";

/** How long every winner is shown: long enough to be enjoyed. A cup's table goes back to the cup 15 s after its match, and its result has to be read in what is left. */
export const SHOWN_MS = 5_500;
/** A picture with a side shorter than this is a phone's, or a small one in the store. */
export const SMALL_PICTURE = 480;

/** How a match's winner is celebrated. One file for each effect; everything they share is behind this. */
interface Celebration {
  /** The stylesheet knows it by this name too (`data-effect`): how dark it gets round the winner. */
  readonly id: string;
  /** How long the winner is shown, in milliseconds. The effect fills all of it, and is going out as it ends. */
  readonly ms: number;
  /** Gets the pictures it is drawn with. */
  readonly load?: () => Promise<void>;
  /** Heard in place of the table's sound for a winner, each `at` milliseconds after the effect begins. Missing: the table's is heard. The still picture has none. */
  readonly sounds?: readonly { readonly name: BonusSound; readonly at: number }[];
}

/** Drawn on a canvas round the winner's avatar, picture by picture. */
export interface DrawnFx extends Celebration {
  /** How much faster than the world's the effect's own clock runs. */
  readonly pace: number;
  /** The fullest moment of it, in the world's milliseconds: the still picture for who wants less motion. */
  readonly stillAt: number;
  readonly begin: (stage: VictoryStage) => void;
}

/** Built of parts that the browser moves by itself: it begins with the table, and the winner's own picture is one of the parts. */
export interface BuiltFx extends Celebration {
  readonly load: () => Promise<void>;
  /** All it cannot do without has come. A winner whose effect has not is shown in the plain one: nobody waits. */
  readonly isHere: () => boolean;
  /** Gets the picture of a crest, by its code, and gives its address; null if it does not come. */
  readonly crest: (code: string) => Promise<string | null>;
  readonly build: (stage: BuiltStage) => BuiltScene;
}

export type VictoryFx = DrawnFx | BuiltFx;

/** Where a scene is built. */
export interface BuiltStage {
  /** All of the picture, with what `components/crystal/CrystalVictory.tsx` has put into it. */
  readonly scene: HTMLElement;
  /** The table under it, and the winner there; null in the store. */
  readonly table: { readonly stage: HTMLElement; readonly winner: HTMLElement | undefined } | null;
  /** `steady`: the player wants no shaken screen. `none`: one picture that stands still. */
  readonly motion: "full" | "steady" | "none";
}

export interface BuiltScene {
  /** The crest of the winner's team, once its picture has come: the scene is whole without one. */
  readonly showCrest: (address: string) => void;
  /** The size of the picture has changed. */
  readonly fit: () => void;
  /** The winner goes, and the table is seen again. */
  readonly leave: () => void;
  /** Nothing is left of it. */
  readonly end: () => void;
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
