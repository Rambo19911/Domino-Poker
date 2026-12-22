"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { createContext, useContext } from "react";

export const NOTHING_WORN: PublicLoadout = {};

/** What the player at this screen wears, as the others see it; a guest wears nothing. */
export const LoadoutContext = createContext<PublicLoadout>(NOTHING_WORN);

export function useLoadout(): PublicLoadout {
  return useContext(LoadoutContext);
}
