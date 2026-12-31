"use client";

import { useEffect, useState } from "react";

import { soundEffects } from "../audio/soundEffects";
import { useSceneSound } from "../audio/useSceneSound";
import { loadClip, picturesMove } from "../live/clips";
import { loadPicture } from "../slam/picture";
import { climbLasts, climbSound, climbTo, medalOf } from "./leaguePictures";

/** The window has opened by then. */
const OPENS_MS = 350;
/** So long one waits for a film that has not come: then the new level is simply there. */
const FILM_WAITS_MS = 3_000;

export interface Climb {
  /** What stands on the column: the medal of the level before, until the film shows how it changes. */
  readonly still: string;
  readonly cue: { readonly key: string; readonly clip: string; readonly ms: number } | null;
  /** The new level is there, and the words with it. */
  readonly isTold: boolean;
  readonly onBegin: (moves: boolean) => void;
  readonly onEnd: () => void;
  /** The film is skipped, and its sound with it. */
  readonly hush: () => void;
}

/** Whoever `goesUp` to `level` sees its medal come out of the one before. For all others it is there at once, as where nothing may move. */
export function useClimb(level: number, goesUp: boolean): Climb {
  const [part, setPart] = useState<"comes" | "film" | "told">(() => (!goesUp || !picturesMove() ? "told" : "comes"));
  const sound = useSceneSound();
  const tell = (): void => setPart("told");
  useEffect(() => {
    if (part !== "comes") return undefined;
    let isOver = false;
    soundEffects.loadSound(climbSound(level));
    const begin = (): void => {
      if (!isOver) setPart("film");
    };
    const opened = new Promise((open) => setTimeout(open, OPENS_MS));
    void Promise.allSettled([loadClip(climbTo(level)), loadPicture(medalOf(level)), opened]).then(begin);
    const late = setTimeout(begin, FILM_WAITS_MS);
    return () => {
      isOver = true;
      clearTimeout(late);
    };
  }, [level, part]);
  return {
    still: medalOf(part === "comes" ? level - 1 : level),
    cue: part === "film" ? { key: `level-${level}`, clip: climbTo(level), ms: climbLasts(level) } : null,
    isTold: part === "told",
    onBegin: (moves) => {
      if (moves) sound.play(climbSound(level));
      else tell();
    },
    onEnd: () => {
      // Whoever goes away in the middle ends it too.
      if (document.hidden) sound.end();
      tell();
    },
    hush: sound.end
  };
}
