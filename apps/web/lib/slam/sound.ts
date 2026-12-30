import type { EffectName } from "../audio/effectFiles";
import { PICTURE_FADE_MS, soundEffects } from "../audio/soundEffects";
import type { SlamSounds } from "./effects/slamFx";

/** Ends the one that was heard last. */
let latest: AbortController | null = null;

/** For what begins in silence: what is still heard of the last slam goes out. */
export const hushSlam = (): void => latest?.abort();

/** What is heard of one slam that has sounds of its own. */
export class SlamSound {
  private readonly over = new AbortController();

  constructor(private readonly sounds: SlamSounds) {
    for (const name of [sounds.before, sounds.strike]) if (name !== undefined) soundEffects.loadSound(name);
  }

  before(): void {
    if (this.sounds.before !== undefined) this.play(this.sounds.before);
  }

  /** `isShort`: what comes after its height is not seen. */
  strike(isShort: boolean): void {
    this.play(this.sounds.strike, isShort ? this.sounds.shortMs : undefined);
  }

  end(): void {
    this.over.abort();
  }

  private play(name: EffectName, lasts?: number): void {
    latest = this.over;
    soundEffects.play(name, { lasts, signal: this.over.signal, fade: PICTURE_FADE_MS });
  }
}
