"use client";

import { leaveLayer, useGameBack, useLayerAddress, type LayerAddress, type LayerMarks } from "../shell/useLayerAddress";

/** The arena's address, as the cup's layer has its own. */
export const BOSS_ARENA_HASH = "#boss-arena";

const MARKS: LayerMarks = { layer: "bossArena", game: "bossGame" };

export function leaveBossArena(history: Parameters<typeof leaveLayer>[0], location: Parameters<typeof leaveLayer>[1]): void {
  leaveLayer(history, location, BOSS_ARENA_HASH, MARKS.layer);
}

/** A game against the bosses starts from the arena, and is left for it. */
export type BossArenaState = LayerAddress;

export function useBossArena(): BossArenaState {
  return useLayerAddress(BOSS_ARENA_HASH, MARKS);
}

/** Back in a game against the bosses: see `useGameBack`. */
export function useBossGameBack(isBossGame: boolean, onBack: () => "stay" | "leave"): void {
  useGameBack(MARKS.game, isBossGame, onBack);
}
