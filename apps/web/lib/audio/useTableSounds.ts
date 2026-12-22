"use client";

import { useEffect, useRef, useState } from "react";

import type { AudioSettings } from "../useAudioSettings";
import { soundEffects } from "./soundEffects";
import { SoundQueue } from "./soundQueue";
import type { TableMoment } from "./tableMoment";
import { soundsBetween } from "./tableSounds";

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
  const [queue] = useState(() => new SoundQueue());

  useEffect(() => soundEffects.openTable(), []);

  useEffect(() => {
    const onVisibility = (): void => {
      queue.drop();
      if (!document.hidden) silentUntil.current = performance.now() + CATCH_UP_MS;
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      queue.drop();
    };
  }, [queue]);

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
