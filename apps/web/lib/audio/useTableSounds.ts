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

/**
 * The sounds of a table on the screen, from what it shows. `moment` is `null` while
 * the table has not come yet; `live`: the link that brings its moves is up.
 */
export function useTableSounds(moment: TableMoment | null, audio: Pick<AudioSettings, "play">, live: boolean): void {
  const seen = useRef<TableMoment | null>(null);
  const wasLive = useRef(live);
  const silentUntil = useRef(0);
  const queue = useSoundQueue();

  useEffect(() => {
    const onVisibility = (): void => {
      if (!document.hidden) silentUntil.current = performance.now() + CATCH_UP_MS;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // At every draw: a moment already heard has nothing between it and itself.
  useEffect(() => {
    if (live && !wasLive.current) silentUntil.current = performance.now() + CATCH_UP_MS;
    wasLive.current = live;
    if (moment === null) return;
    const sounds = soundsBetween(seen.current, moment);
    seen.current = moment;
    if (performance.now() >= silentUntil.current) queue.add(sounds, (sound) => audio.play(sound));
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
