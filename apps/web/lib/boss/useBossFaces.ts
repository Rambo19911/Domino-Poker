"use client";

import type { GameState } from "@domino-poker/core";
import { useEffect, useMemo, useState } from "react";

import type { LiveFace } from "../../components/live/LiveFaces";
import { forgetClips, loadClip, picturesMove } from "../live/clips";
import { bossFaceClip } from "./bossArt";
import { BOSS_MOODS, bossMoods, type BossMoods } from "./bossMoods";
import { BOSS_FACES, BOSSES } from "./bosses";

const NONE: ReadonlyMap<string, LiveFace> = new Map();
/** As long as a clip is: after it a face that is drawn anew, as when a phone is turned, is at rest. */
const FELT_MS = 4_000;
const AT_REST: BossMoods = [null, null, null];
/** Every mood of every boss, by the still picture of its face. */
export const BOSS_FACE_CLIPS: readonly string[] = BOSSES.flatMap(({ id }) => BOSS_MOODS.map((mood) => bossFaceClip(id, mood)));

/** The bosses' faces at the table of a game against them, each with the mood of the moment. */
export function useBossFaces(game: GameState, isBossGame: boolean): ReadonlyMap<string, LiveFace> {
  const now = bossMoods(game);
  // A moment's moods are those it began with.
  const [felt, setFelt] = useState(now);
  if (felt.moment !== now.moment) setFelt(now);

  const { moment } = felt;
  useEffect(() => {
    const timer = window.setTimeout(() => setFelt({ moment, moods: AT_REST }), FELT_MS);
    return () => window.clearTimeout(timer);
  }, [moment]);

  useEffect(() => {
    if (!isBossGame || !picturesMove()) return undefined;
    for (const clip of BOSS_FACE_CLIPS) void loadClip(clip);
    return forgetClips;
  }, [isBossGame]);

  return useMemo(() => {
    if (!isBossGame) return NONE;
    return new Map(
      BOSSES.map(({ id }, nth) => {
        const mood = felt.moods[nth] ?? null;
        return [BOSS_FACES[nth]!, { loop: bossFaceClip(id, "idle"), cue: mood === null ? null : { key: felt.moment, clip: bossFaceClip(id, mood) } }];
      })
    );
  }, [felt, isBossGame]);
}
