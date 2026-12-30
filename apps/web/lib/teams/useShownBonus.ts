"use client";

import { useEffect, useState } from "react";

import { filmsPlay } from "../../components/live/filmsPlay";
import { loadClip } from "../live/clips";
import { bonusAt, type RingBonus } from "./bonuses";
import type { Scene } from "./useNewLevel";

export interface ShownBonus {
  /** What stands in the crystal's place; `null`: the crystal itself. */
  readonly shown: RingBonus | null;
  /** `null` brings the crystal back. */
  readonly show: (bonus: RingBonus | null) => void;
}

/**
 * What of the ring is looked at. The crystal has its place while it grows, and what the new level opens is the last act of that:
 * it is shown by itself, as often as the growth is, once for each member. Also to who went away in the middle of it.
 */
export function useShownBonus(scene: Scene | null): ShownBonus {
  const [shown, show] = useState<RingBonus | null>(null);
  const [before, setBefore] = useState(scene);
  if (scene !== before) {
    setBefore(scene);
    if (before === null) show(null);
    else if (scene === null) show(bonusAt(before.level) ?? null);
  }
  const coming = scene === null ? undefined : bonusAt(scene.level)?.film.film;
  useEffect(() => {
    if (coming !== undefined && filmsPlay()) void loadClip(coming);
  }, [coming]);
  return { shown, show };
}
