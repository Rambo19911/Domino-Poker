"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { SlamCue } from "../slam/player";
import type { AudioSettings } from "../useAudioSettings";
import { soundEffects } from "./soundEffects";
import { SoundQueue } from "./soundQueue";
import type { TableMoment } from "./tableMoment";
import { CUE_SOUND, soundsBetween } from "./tableSounds";

/** How long a table is silent once its link is back or its page is looked at again: what happened meanwhile comes in then, and is not news. */
export const CATCH_UP_MS = 1_000;

/** The clicks of the last seconds before a start: a table's effects tell nothing of them. */
export function useCountdownSound(moment: TableMoment | null, audio: Pick<AudioSettings, "play">): void {
  const seen = useRef<TableMoment | null>(null);
  // At every draw: a second already heard has nothing between it and itself.
  useEffect(() => {
    if (moment === null) return;
    const clicks = soundsBetween(seen.current, moment).includes("bidClick");
    seen.current = moment;
    if (clicks) audio.play("bidClick");
  });
}

/**
 * The sounds of a table that has effects: each is due when `SlamEffect` cues it, so a
 * tile is heard as it hits the table. What is not to be heard it says itself.
 */
export function useCueSounds(audio: Pick<AudioSettings, "play">): (cue: SlamCue) => void {
  const queue = useSoundQueue();
  return useCallback(({ cue, heard }) => void (heard && queue.add([CUE_SOUND[cue]], (sound) => audio.play(sound))), [queue, audio]);
}

/** A table is on the screen, and its sounds are at hand. What waits is dropped as the page is hidden, or the table leaves it. */
function useSoundQueue(): SoundQueue {
  const [queue] = useState(() => new SoundQueue());

  useEffect(() => soundEffects.openTable(), []);

  useEffect(() => {
    const drop = (): void => queue.drop();
    document.addEventListener("visibilitychange", drop);
    return () => {
      document.removeEventListener("visibilitychange", drop);
      drop();
    };
  }, [queue]);

  return queue;
}
