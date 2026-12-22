"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { createContext, useContext } from "react";

export const NOTHING_WORN: PublicLoadout = {};

/** What the player at this screen wears, as the others see it; a guest wears nothing. */
export const LoadoutContext = createContext<PublicLoadout>(NOTHING_WORN);

export function useLoadout(): PublicLoadout {
  return useContext(LoadoutContext);
}

/** The title the player at this screen has earned, in their language, whatever they wear instead; null for a guest. */
export const EarnedTitleContext = createContext<string | null>(null);

export function useEarnedTitle(): string | null {
  return useContext(EarnedTitleContext);
}
