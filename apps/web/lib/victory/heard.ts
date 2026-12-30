import { PICTURE_FADE_MS, soundEffects } from "../audio/soundEffects";
import { hushSlam } from "../slam/sound";
import type { VictoryFx } from "./effects/victoryFx";

/** What is heard of a victory with sounds of its own, from the moment it begins until `over` is aborted. */
export function hearVictory({ sounds }: VictoryFx, over: AbortController): void {
  if (sounds === undefined) return;
  hushSlam();
  const { signal } = over;
  for (const { name, at } of sounds) soundEffects.play(name, { after: at, signal, fade: PICTURE_FADE_MS });
  // Its picture stands still in a hidden page, and the sound would run on without it.
  const look = (): void => {
    if (document.hidden) over.abort();
  };
  document.addEventListener("visibilitychange", look, { signal });
}
