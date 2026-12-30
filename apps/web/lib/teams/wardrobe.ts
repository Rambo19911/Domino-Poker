"use client";

import { loadoutPlace, type CrystalBonus } from "@domino-poker/shared";
import { createContext, useContext, useEffect, useState } from "react";

import { itemState, type ItemState } from "../store/itemState";
import type { UsePlayerStore } from "../store/usePlayerStore";

/** What the account has in the store and wears, as far as the screens of Teams change it. */
export type Wardrobe = Pick<UsePlayerStore, "owned" | "worn" | "load" | "wear">;

export const WardrobeContext = createContext<Wardrobe>({ owned: null, worn: null, load: async () => undefined, wear: async () => false });

export interface Wearing {
  readonly state: ItemState;
  /** The last press was not saved. */
  readonly hasFailed: boolean;
  /** Puts it on in its place, as the store does. */
  readonly wear: () => void;
}

/** What the player can do now with something the crystal opens. `isOpen`: the team has it, and if the store has not heard of that yet it is asked. */
export function useWearing(bonus: CrystalBonus, isOpen: boolean): Wearing {
  const { owned, worn, load, wear } = useContext(WardrobeContext);
  const [hasFailed, setHasFailed] = useState(false);
  const state = itemState(bonus, { signedIn: true, balance: null, owned, loadout: worn?.loadout ?? null, season: undefined });
  const isUnheard = isOpen && state.kind === "locked";
  useEffect(() => {
    if (isUnheard) void load();
  }, [isUnheard, load]);
  return {
    state,
    hasFailed,
    wear: () => {
      const place = loadoutPlace(bonus.kind);
      if (place === undefined) return;
      setHasFailed(false);
      void wear(place, bonus.id).then((isSaved) => setHasFailed(!isSaved));
    }
  };
}
