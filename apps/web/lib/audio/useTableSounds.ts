"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { effectsAllowed } from "../effects/motion";
import { tellDeal } from "../slam/dealt";
import { slamFx } from "../slam/effects";
import type { SlamCue } from "../slam/player";
import { tableEffects } from "../tableEffects";
import { useUniformTiles } from "../uniformTiles";
import type { AudioSettings } from "../useAudioSettings";
import { bonusSounds, dealSounds } from "./bonusSounds";
import { soundEffects } from "./soundEffects";
import { SoundQueue } from "./soundQueue";
import type { TableMoment } from "./tableMoment";
import { CUE_SOUND, scoreSound, soundsBetween, type ScoreSound } from "./tableSounds";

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
 * `moment`: what the table shows; with All Fives the points of a tile are heard with it. `looks`: what its players
 * wear, and `emblem` the item in its middle: the bonuses of a team's crystal are heard by all.
 */
export function useCueSounds(audio: Pick<AudioSettings, "play">, moment: TableMoment | null = null, looks: Looks = [], emblem?: string): (cue: SlamCue) => void {
  const queue = useSoundQueue();
  const inAir = useScoresInAir(moment);
  const playBonus = useBonusSounds(moment, looks, emblem);
  const hasPoints = moment?.points !== undefined;
  useEffect(() => {
    if (hasPoints) soundEffects.loadPlace("fives");
  }, [hasPoints]);

  return useCallback(
    (cue) => {
      const usual = CUE_SOUND[cue.cue];
      const score = cue.cue === "landed" ? inAir.current.shift() : null;
      if (cue.heard) {
        // Also where an effect has a sound of its own in place of the usual one: what follows it keeps its time.
        queue.add(score ? [usual, score] : [usual], (sound) => {
          if (sound !== usual || cue.own !== true) audio.play(sound);
        });
      }
      playBonus(cue);
    },
    [queue, inAir, audio, playBonus]
  );
}

type Looks = readonly (PublicLoadout | undefined)[];

/** What the bonuses of a table are heard by. */
interface BonusTable {
  readonly looks: Looks;
  readonly emblem: string | undefined;
  /** Nothing was played at it yet. */
  readonly isOpening: boolean;
  /** Every tile is drawn alike, whatever its player wears. */
  readonly isUniform: boolean;
}

/** Loads the sounds of the bonuses worn at a table and the pictures of its slams, and gives what plays those that come with a deal or a tile. */
function useBonusSounds(moment: TableMoment | null, looks: Looks, emblem: string | undefined): (cue: SlamCue) => void {
  const worn = itemsOf(looks).join();
  useEffect(() => {
    const items = worn.split(",");
    for (const sound of bonusSounds(items)) soundEffects.loadSound(sound);
    if (tableEffects.on() && effectsAllowed()) for (const item of items) void slamFx(item)?.load?.();
  }, [worn]);

  const now: BonusTable = { looks, emblem, isOpening: useIsOpening(moment), isUniform: useUniformTiles() };
  const table = useRef(now);
  table.current = now;
  return useCallback((cue) => playBonus(cue, table.current), []);
}

const itemsOf = (looks: Looks): readonly string[] => [...new Set(looks.flatMap((look) => Object.values(look ?? {})))].filter((item) => typeof item === "string");

/** Until the first tile or round of a table that has been seen. While the table is drawn, not after it: a deal is told of before any effect runs. */
function useIsOpening(moment: TableMoment | null): boolean {
  const isOpening = useRef(true);
  if (moment !== null && (moment.round > 1 || moment.tiles > 0)) isOpening.current = false;
  return isOpening.current;
}

/** They come with a picture that moves, and so not for who wants less motion. What is drawn over a deal begins with its sound. */
function playBonus({ cue, heard, tone }: SlamCue, { looks, emblem, isOpening, isUniform }: BonusTable): void {
  if (!heard || !effectsAllowed()) return;
  if (cue === "deal") {
    tellDeal();
    for (const sound of dealSounds(looks, emblem, isOpening)) soundEffects.play(sound);
  }
  if (tone !== undefined && !isUniform) soundEffects.play("livingCrystal", { rate: tone });
}

/** What the points of each tile that has not hit the table yet will sound like, the first played first; `null` for a tile without any. */
function useScoresInAir(moment: TableMoment | null): RefObject<(ScoreSound | null)[]> {
  const inAir = useRef<(ScoreSound | null)[]>([]);
  const seen = useRef<TableMoment | null>(null);
  // While the table is drawn, not after it: a plain tile is down before any effect of this hook runs.
  if (moment !== null) {
    if (soundsBetween(seen.current, moment).includes("tilePlaced")) inAir.current.push(scoreSound(seen.current, moment));
    seen.current = moment;
  }
  return inAir;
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
