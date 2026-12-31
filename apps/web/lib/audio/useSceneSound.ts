"use client";

import { useEffect, useState } from "react";

import type { EffectName } from "./effectFiles";
import { soundEffects } from "./soundEffects";

export interface SceneSound {
  readonly play: (sound: EffectName) => void;
  /** The scene was broken off: its sound goes out with it. One that was seen to its end may ring on. */
  readonly end: () => void;
}

/** The sound of a scene of this component: it is never heard without its picture. */
export function useSceneSound(): SceneSound {
  const [sound] = useState(newSound);
  useEffect(() => sound.end, [sound]);
  return sound;
}

function newSound(): SceneSound {
  let playing: AbortController | null = null;
  const end = (): void => playing?.abort();
  return {
    play: (sound) => {
      end();
      playing = new AbortController();
      soundEffects.voice(undefined, playing.signal).play(sound);
    },
    end
  };
}
