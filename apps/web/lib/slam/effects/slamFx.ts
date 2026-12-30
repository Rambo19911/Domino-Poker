import type { BonusSound } from "../../audio/effectFiles";
import type { Point } from "../geometry";
import type { Make, Mark, Particle } from "../particles";

/** What an effect does as its tile hits the table. One file for each effect; everything they share is behind this. */
export interface SlamFx {
  /** How much longer than the others its tile hangs before it comes down, in milliseconds. */
  readonly air?: number;
  /** For how long everything stands still as the tile hits, in milliseconds; missing: by how hard it does. */
  readonly stop?: number;
  /** The flash of its strike. For who wants less motion, a short light in this colour is all there is of the effect. */
  readonly light: Light;
  /** What comes before the strike, from `BEFORE_MS` into the throw. */
  readonly before?: (stage: SlamStage) => void;
  readonly strike: (stage: SlamStage) => void;
  /** Missing: it is heard as the table's own knock of a tile. */
  readonly sounds?: SlamSounds;
  /** Gets the pictures it is drawn with. Asked for with a table at which somebody wears it. */
  readonly load?: () => Promise<void>;
  /** What is seen in its place where the moment is no great one (`WHOLE_FROM`), and soon after one that was seen whole. Missing: it is always the same. */
  readonly short?: SlamFx;
}

/** A moment with this much power is a great one: the highest trump so far, a tile that decides a bid, one that wins. */
export const WHOLE_FROM = 1;

/** What is heard of an effect that has sounds of its own. They go out with its picture. */
export interface SlamSounds {
  /** With what comes before the strike. */
  readonly before?: BonusSound;
  /** With the strike, in place of the table's knock. */
  readonly strike: BonusSound;
  /** So much of the strike's is heard, in milliseconds; missing: all of it. */
  readonly lastsMs?: number;
  /** The same where what comes after its height is not seen: with less motion. */
  readonly shortMs: number;
}

export interface Light {
  readonly color: string;
  readonly brightness: number;
}

/** The tile has almost risen. */
export const BEFORE_MS = 198;

/** What an effect can do to the table. Sizes are in 1/80 of a tile's width, from the middle of the slammed tile. */
export interface SlamStage {
  readonly make: Make;
  /** How hard the tile comes down; 1 is a slam in full. */
  readonly power: number;
  /** The slammed tile lies on its side, as in a line of Classic Domino. */
  readonly lying: boolean;
  /** Of what flies on a computer, so much flies here: for what `scatter` does not throw. */
  readonly share: number;
  /** Where the top of the screen is. */
  readonly sky: number;
  /** The tiles on the table that the moment reaches, without the slammed one and the player's own hand, which is never coloured. */
  readonly tiles: readonly ReachedTile[];
  /** `ms` later, unless the effect has ended by then. */
  readonly later: (ms: number, act: () => void) => void;
  /** `aside`: how much of the knock goes to the right. */
  readonly shake: (strength: number, aside?: number) => void;
  /** Keeps the table trembling at least this much. */
  readonly tremble: (strength: number) => void;
  readonly flash: (light: Light) => void;
  /** Darkens the table round the tile, 0 to 1, until it is told otherwise. */
  readonly shade: (part: number) => void;
  /** Draws the tiles in to the middle, and round it, until the strike. `part`: how strongly, 1 as usual. */
  readonly pull: (part?: number) => void;
  /** Holds the slammed tile up in its place, so that it is seen by this part larger, until it is told otherwise. */
  readonly carry: (part: number) => void;
  /** Pushes the tiles the moment reaches away from the slammed one, the nearest first and hardest. `speed`: how far the push gets in a second; `lift`: how high they jump, 1 as usual. */
  readonly blast: (strength: number, speed?: number, lift?: number) => void;
  readonly mark: (mark: Mark) => void;
  /** The tile that this one turns up; null when there is none, or the table does not show it. */
  readonly hit: () => HitTile | null;
  /** `count`: at a power of 0.75; more with more power, and half on a phone. */
  readonly scatter: (count: number, make: () => Particle) => void;
}

/** Another player's tile, or the player's own: the only one of a hand that an effect lights up. */
export interface HitTile extends ReachedTile {
  /** It turns over, and its face stays up. Until then it shows its back. */
  readonly turn: () => void;
}

/** A tile the slam reaches. */
export interface ReachedTile {
  /** How far its place is. */
  readonly far: number;
  /** Where it is now. */
  readonly at: () => Point;
  readonly kick: (x: number, y: number, turn: number, lift: number) => void;
  /** Lights it up, 0 to 1; the light goes out by itself. */
  readonly charge: (color: string, seen: number) => void;
  /** It stands still, and its light stays, until it is let go. */
  readonly freeze: () => void;
  readonly thaw: () => void;
}
