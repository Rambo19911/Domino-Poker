"use client";

import type { PublicKey } from "@domino-poker/shared";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { useSwitches } from "../switches/useSwitches";
import { createPlayerCard, ownPlayerCard, type PlayerCard, type PlayerCardState } from "./playerCard";

export type UsePlayerCard = Pick<PlayerCard, "load" | "toggleTrophy" | "showStats"> & { readonly state: PlayerCardState };

/** The card of the player with this key, asked for at once. `ownToken`: when it is the card of who looks at it. */
export function usePlayerCard(key: PublicKey, ownToken: string | undefined): UsePlayerCard {
  const card = useMemo(() => (ownToken === undefined ? createPlayerCard(key, undefined) : ownPlayerCard(key, ownToken)), [key, ownToken]);
  const state = useSyncExternalStore(card.subscribe, card.get, card.get);
  const hasLeague = useSwitches().isOn("league");
  const load = useCallback(() => card.load(hasLeague), [card, hasLeague]);
  useEffect(() => void load(), [load]);
  return { state, load, toggleTrophy: card.toggleTrophy, showStats: card.showStats };
}
