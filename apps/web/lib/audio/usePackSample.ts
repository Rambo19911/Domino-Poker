"use client";

import { useCallback, useEffect, useRef } from "react";

import { playSample, SAMPLE_SOUNDS } from "./packSample";
import { soundEffects } from "./soundEffects";

/**
 * Plays the sample of the pack looked at, anew at each call. It ends when another
 * pack is looked at, when what shows it is gone and when the page is left. `on`:
 * the sounds are on; its files are loaded only then.
 */
export function usePackSample(pack: string | undefined, on: boolean): () => void {
  const playing = useRef<AbortController | null>(null);

  useEffect(() => {
    if (on) soundEffects.loadPack(pack, SAMPLE_SOUNDS);
  }, [pack, on]);

  useEffect(() => {
    const stop = (): void => playing.current?.abort();
    const onVisibility = (): void => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [pack]);

  return useCallback(() => {
    playing.current?.abort();
    playing.current = new AbortController();
    void playSample(soundEffects, pack, playing.current.signal);
  }, [pack]);
}
