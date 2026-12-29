"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { soundEffects } from "../audio/soundEffects";
import { firstLandsIn, landsIn } from "../effects/coinFlight";
import { effectsAllowed } from "../effects/motion";
import { loadClip, picturesMove } from "../live/clips";
import { fetchParcels } from "../parcels/parcelApi";
import { loadPicture } from "../slam/picture";
import { knownLevel } from "./crystal";
import { crystalGrowth, crystalPictures } from "./crystalPictures";
import { useReader } from "./mine";
import { giftsOf, givesOwn, SCENES, sizeOf, soundOf, type OwnGift } from "./newLevel";
import type { InTeam, PartProps } from "./parts";
import { heart, meIn } from "./useFlights";
import { useOnce } from "./useOnce";

/** The crystal grows before the player's eyes. */
export interface Scene {
  /** The level they knew, and the one it grows to. */
  readonly from: number;
  readonly level: number;
  /** "asked": the film is to begin in this moment. "film": it plays. "words": and is calm by now. "rest": it is over. "leaves": so is all that was told of it. */
  readonly part: "asked" | "film" | "words" | "rest" | "leaves";
  /** It is shown by the film. Else the new level is simply there. */
  readonly moves: boolean;
  /** What has come with it for the player alone. */
  readonly gifts: readonly OwnGift[];
}

export interface NewLevel {
  /** What stands on the pedestal. */
  readonly pictures: { readonly still: string; readonly loop: string };
  /** The level the marble tells of: the last one until the words of the new one have come. */
  readonly told: number;
  readonly scene: Scene | null;
  /** The film, for the picture of the crystal. */
  readonly cue: { readonly key: string; readonly clip: string; readonly ms: number } | null;
  /** It is shown now or in a moment, and what else there is of the crystal waits for it. */
  readonly isAhead: boolean;
  /** That picture tells how the film goes. */
  readonly onBegin: (moves: boolean) => void;
  readonly onEnd: () => void;
}

/** So long after the first coin, or after the news where none flies, the bar on the marble is full. */
const BAR_MS = 450;
/** So long one waits for a film that has not come: it is shown this once. */
const FILM_WAITS_MS = 3_000;
/** The words are read, and what has fallen is looked at. */
const REST_MS = { alone: 3_200, withGifts: 5_500 } as const;
/** Then they go, and the marble is as it was. */
const LEAVES_MS = 350;

/** In so many milliseconds the coins on their way to the crystal are in it, and the bar is full. The window they come from is closed by now. */
const afterCoins = (): number => (effectsAllowed() ? Math.max(landsIn(heart()), firstLandsIn(heart()) + BAR_MS) : 0);

/** Has all at hand that shows how the crystal grows to this level. Done when the film is here, or will not come. */
export async function bringGrowth(level: number): Promise<void> {
  if (!picturesMove()) return;
  soundEffects.loadSound(soundOf(level));
  loadPicture(crystalPictures(level).still).catch(() => undefined);
  await loadClip(crystalGrowth(level));
}

/**
 * The crystal of the team has grown to another level: whoever has not seen it on any device sees it once, however many levels
 * there were since, when the screen has opened and the coins that have brought it are in. `isLookedAt`: the page is seen, and no
 * window lies over the hall. Where the crystal is not on the page nobody asks for this, and it waits.
 */
export function useNewLevel({ state, press }: Pick<PartProps<InTeam>, "state" | "press">, isLookedAt: boolean): NewLevel {
  const { level, teamId } = state;
  const [scene, setScene] = useState<Scene | null>(null);
  const [opened] = useState(level);
  const known = knownLevel(state);
  const whose = `${meIn(state)} ${teamId} `;
  /** The level that need not be waited for any more: its film is here, or does not come. */
  const [ready, setReady] = useState<number | null>(null);
  const { isDue, last } = useOnce({
    memory: "domino-poker-crystal-level",
    name: `${whose}${level}`,
    isNew: known < level,
    isHeld: scene !== null || !isLookedAt || ready !== level,
    waits: afterCoins,
    show: () => setScene({ from, level, part: "asked", moves: false, gifts: [] }),
    tell: () => press("seen/level", { teamId, level })
  });
  const from = isDue ? Math.max(known, shownBefore(last, whose)) : level;
  useBringing(isDue ? level : null, setReady);
  const { onBegin, onEnd } = useCourse(scene, setScene);
  useGifts(scene, state.name, setScene);

  const { still, loop } = crystalPictures(scene?.level ?? levelUntil(from, level));
  return {
    // Of the one that is there as the screen opens the loop would come only to go again.
    pictures: { still, loop: isDue && level === opened ? still : loop },
    told: toldNow(scene, from, level),
    scene,
    cue: scene && cueOf(scene, whose),
    isAhead: isDue || scene !== null,
    onBegin,
    onEnd
  };
}

const cueOf = ({ level }: Scene, whose: string): NonNullable<NewLevel["cue"]> => ({ key: `${whose}${level}`, clip: crystalGrowth(level), ms: SCENES[sizeOf(level)].film });

/** The level this tab has shown last of this player's team. */
const shownBefore = (last: string | null, whose: string): number => (last?.startsWith(whose) ? Number(last.slice(whose.length)) : 0);

/** What stands there until the growth is seen. Where nothing moves the new level is there from the first moment on. */
const levelUntil = (from: number, level: number): number => (picturesMove() ? from : level);

/** The marble tells of the new level with the words, when the film has shown it. */
function toldNow(scene: Scene | null, from: number, level: number): number {
  if (scene === null) return levelUntil(from, level);
  return scene.part === "asked" || scene.part === "film" ? levelUntil(scene.from, scene.level) : scene.level;
}

type Change = (to: (now: Scene | null) => Scene | null) => void;

/** Loads what shows the growth to `level`, and says when it is not to be waited for any more. */
function useBringing(level: number | null, onReady: (level: number) => void): void {
  useEffect(() => {
    if (level === null) return undefined;
    let isOver = false;
    const come = (): void => {
      if (!isOver) onReady(level);
    };
    void bringGrowth(level).then(come);
    const late = setTimeout(come, FILM_WAITS_MS);
    return () => {
      isOver = true;
      clearTimeout(late);
    };
  }, [level, onReady]);
}

/** What comes after each part, and in how many milliseconds; `null`: the film says when. */
function nextOf({ level, part, gifts }: Scene): { readonly part: Scene["part"] | "over"; readonly ms: number } | null {
  switch (part) {
    case "film":
      return { part: "words", ms: SCENES[sizeOf(level)].words };
    case "rest":
      return { part: "leaves", ms: gifts.length > 0 ? REST_MS.withGifts : REST_MS.alone };
    case "leaves":
      return { part: "over", ms: LEAVES_MS };
    default:
      return null;
  }
}

/** Takes the scene from one part to the next, with its sound. Whoever goes away in the middle comes back to the new level. */
function useCourse(scene: Scene | null, change: Change): Pick<NewLevel, "onBegin" | "onEnd"> {
  const sound = useSoundOfScene();
  const go = (part: Scene["part"]): void => change((now) => now && { ...now, part });
  useNext(scene && nextOf(scene), (part) => (part === "over" ? change(() => null) : go(part)));
  useWhenLeft(scene !== null, () => {
    sound.end();
    change(() => null);
  });
  return {
    onBegin: (moves) => {
      change((now) => now && { ...now, part: moves ? "film" : "rest", moves });
      if (moves && scene !== null) sound.play(scene.level);
    },
    onEnd: () => go("rest")
  };
}

/** The sound of the film, which ends with whatever ends that: it is never heard alone. */
function useSoundOfScene(): { readonly play: (level: number) => void; readonly end: () => void } {
  const playing = useRef<AbortController | null>(null);
  useEffect(() => () => playing.current?.abort(), []);
  return {
    play: (level) => {
      playing.current = new AbortController();
      soundEffects.voice(undefined, playing.current.signal).play(soundOf(level));
    },
    end: () => playing.current?.abort()
  };
}

/** Goes on to `next` when its time has come. */
function useNext(next: ReturnType<typeof nextOf>, goOn: (part: Scene["part"] | "over") => void): void {
  const now = useEffectEvent(goOn);
  const { part, ms }: Partial<NonNullable<typeof next>> = next ?? {};
  useEffect(() => {
    if (part === undefined) return undefined;
    const timer = setTimeout(() => now(part), ms);
    return () => clearTimeout(timer);
  }, [part, ms]);
}

/** While something is on: the page is not looked at any more. */
function useWhenLeft(isOn: boolean, onLeft: () => void): void {
  const left = useEffectEvent(onLeft);
  useEffect(() => {
    if (!isOn) return undefined;
    const look = (): void => {
      if (document.hidden) left();
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [isOn]);
}

/** Asks what the levels have brought the player, if they are such that do. What does not come in time is found in the lobby all the same. */
function useGifts(scene: Scene | null, team: string, change: Change): void {
  const token = useReader();
  const { from = 0, level = 0 } = scene ?? {};
  useEffect(() => {
    if (token === null || !givesOwn(from, level)) return undefined;
    let isOver = false;
    void fetchParcels(token).then((waiting) => {
      if (!isOver && waiting !== null) change((now) => now && { ...now, gifts: giftsOf(waiting, team, from, level) });
    });
    return () => {
      isOver = true;
    };
  }, [token, team, from, level, change]);
}
