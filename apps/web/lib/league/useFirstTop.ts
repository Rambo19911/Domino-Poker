"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { soundEffects } from "../audio/soundEffects";
import { useSceneSound } from "../audio/useSceneSound";
import { ScenePlayer } from "../effects/scenePlayer";
import { loadChange, loadClip, picturesMove } from "../live/clips";
import { usePageSeen } from "../notices/usePageSeen";
import { loadPicture } from "../slam/picture";
import { picturePath } from "../store/shopArt";
import { MOMENTS } from "./firstTop/moments";
import { TopStage } from "./firstTop/stage";
import { LEVELS, medalOf, TOP_FILM, TOP_PIECES, TOP_STAND, TOP_TROPHY } from "./leaguePictures";
import { openTopGifts, TOP_GIFTS } from "./topGifts";

/** The window has opened by then. */
const OPENS_MS = 350;
/** It is seen once in a life, so its pictures are waited for longer than those of any other. After that all of it is simply there. */
const PICTURES_WAIT_MS = 8_000;

export const TOP_MEDAL = medalOf(LEVELS.length);

/** All that the scene is made of. `film`: an address of its own, so that it begins at its first picture. */
interface Reel {
  readonly film: string;
  readonly pieces: HTMLImageElement;
}

export interface FirstTop {
  /** What has all the parts of the scene in it. */
  readonly page: RefObject<HTMLDivElement | null>;
  /** "comes": its pictures are on their way. "plays". "stands": as it ends. */
  readonly part: "comes" | "plays" | "stands";
  /** The film of the medal, while it plays. */
  readonly film: string | null;
  /** The words come, and what is given can be answered: there is nothing to skip any more. */
  readonly isGiven: boolean;
  /** To its end, at once. */
  readonly skip: () => void;
  /** The player has seen what they were given: it need not wait in the lobby any more. */
  readonly take: () => void;
}

/** The scene of the first time on the highest level. Without motion, and where its pictures do not come, it stands as it ends. */
export function useFirstTop(token: string | null): FirstTop {
  const page = useRef<HTMLDivElement>(null);
  const [part, setPart] = useState<FirstTop["part"]>(() => (picturesMove() ? "comes" : "stands"));
  const [isGiven, setIsGiven] = useState(part === "stands");
  const stand = (): void => {
    setPart("stands");
    setIsGiven(true);
  };
  const reel = useReel(part === "comes", () => setPart("plays"), stand);
  const player = usePlayed(page, part === "plays" ? reel : null, () => setIsGiven(true), stand);
  useStanding(page, part === "stands");
  const take = useTaken(token, part === "stands");
  return {
    page,
    part,
    film: part === "plays" ? (reel?.film ?? null) : null,
    isGiven,
    skip: () => (player.current === null ? stand() : player.current.end()),
    take
  };
}

/** Its pictures, once all of them are here; `onNone`: one of them does not come, or not in time. */
function useReel(isAwaited: boolean, onReady: () => void, onNone: () => void): Reel | null {
  const [reel, setReel] = useState<Reel | null>(null);
  const settle = useEffectEvent((come: Reel | null) => {
    setReel(come);
    if (come === null) onNone();
    else onReady();
  });
  useEffect(() => {
    if (!isAwaited) return undefined;
    let isOver = false;
    const end = (come: Reel | null): void => {
      if (isOver) return come === null ? undefined : URL.revokeObjectURL(come.film);
      isOver = true;
      settle(come);
    };
    soundEffects.loadSound("leagueTop");
    loadReel().then(end, () => end(null));
    const late = setTimeout(end, PICTURES_WAIT_MS, null);
    return () => {
      isOver = true;
      clearTimeout(late);
    };
  }, [isAwaited]);
  useEffect(() => () => (reel === null ? undefined : URL.revokeObjectURL(reel.film)), [reel]);
  return reel;
}

async function loadReel(): Promise<Reel | null> {
  const opened = new Promise((open) => setTimeout(open, OPENS_MS));
  void loadClip(TOP_FILM);
  const others = [TOP_STAND, TOP_TROPHY, picturePath(TOP_GIFTS.emblem.id)!].map(loadPicture);
  const [pieces] = await Promise.all([loadPicture(TOP_PIECES), ...others, opened]);
  // The last: its address has to be given back, and so nothing may fail after it.
  const film = await loadChange(TOP_FILM, TOP_MEDAL);
  return film === null ? null : { film, pieces };
}

/** Plays it by the page's clock, with its sound. A hidden tab and a window of another size end it: then it stands, and is silent. */
function usePlayed(page: RefObject<HTMLElement | null>, reel: Reel | null, onGiven: () => void, onOver: () => void): RefObject<ScenePlayer | null> {
  const player = useRef<ScenePlayer | null>(null);
  const sound = useSceneSound();
  const given = useEffectEvent(onGiven);
  const over = useEffectEvent(onOver);
  // Before the film is drawn for the first time: both begin with the same picture of the screen.
  useLayoutEffect(() => {
    if (reel === null) return undefined;
    const show = new TopStage(page.current!).open(reel.pieces);
    let isGiven = false;
    const draw = (time: number): void => {
      show(time);
      if (isGiven || time < MOMENTS.title) return;
      isGiven = true;
      given();
    };
    const playing = new ScenePlayer(draw, MOMENTS.end, (end) => {
      player.current = null;
      if (end === "cut") sound.end();
      over();
    });
    player.current = playing;
    sound.play("leagueTop");
    playing.play();
    return () => playing.end();
  }, [page, reel, sound]);
  return player;
}

/** Everything in its place, in a window of any size. */
function useStanding(page: RefObject<HTMLElement | null>, isStanding: boolean): void {
  useLayoutEffect(() => {
    if (!isStanding) return undefined;
    const stage = new TopStage(page.current!);
    const rest = (): void => stage.rest();
    rest();
    window.addEventListener("resize", rest);
    return () => window.removeEventListener("resize", rest);
  }, [page, isStanding]);
}

/** Opens the three gifts on the server, once: when the scene is over and somebody looks, or with the player's answer before that. Whoever leaves earlier finds them in the lobby. */
function useTaken(token: string | null, isOver: boolean): () => void {
  const isTaken = useRef(false);
  const isSeen = usePageSeen();
  const take = (): void => {
    if (isTaken.current || token === null) return;
    isTaken.current = true;
    void openTopGifts(token);
  };
  const takeNow = useEffectEvent(take);
  useEffect(() => {
    if (isOver && isSeen) takeNow();
  }, [isOver, isSeen]);
  return take;
}
