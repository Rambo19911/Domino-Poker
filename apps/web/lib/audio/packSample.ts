import type { TableSound } from "./effectFiles";
import type { SoundEffects } from "./soundEffects";
import { SoundQueue } from "./soundQueue";

/** The steps of a table in a sample, and when each comes, in milliseconds. A step's own sounds follow one another as at a table (`SoundQueue`). */
const STEPS: readonly { readonly at: number; readonly sounds: readonly TableSound[] }[] = [
  { at: 0, sounds: ["deal"] },
  // The last knock of the longest deal, the standard one, is heard at 1.25 s.
  { at: 1_300, sounds: ["tilePlaced"] },
  { at: 1_650, sounds: ["tilePlaced", "trickComplete"] }
];

/** What a sample is made of. */
export const SAMPLE_SOUNDS: readonly TableSound[] = ["deal", "tilePlaced", "trickComplete"];

/**
 * How a pack sounds, in about two seconds: a deal, two tiles and a trick. `pack` is
 * the one looked at, whatever the player wears. It is over as soon as `signal` ends.
 */
export async function playSample(effects: SoundEffects, pack: string | undefined, signal: AbortSignal): Promise<void> {
  const voice = effects.voice(pack, signal);
  // All of it first: a file that came late would be out of its place.
  await voice.load(SAMPLE_SOUNDS);
  if (signal.aborted) return;
  const queue = new SoundQueue();
  const steps = STEPS.map(({ at, sounds }) => setTimeout(() => queue.add(sounds, voice.play), at));
  signal.addEventListener("abort", () => {
    steps.forEach(clearTimeout);
    queue.drop();
  });
}
