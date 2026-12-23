"use client";

import { createContext } from "react";

/** The coins of the player at this screen, for a place inside a game that spends some. */
export interface Coins {
  readonly signedIn: boolean;
  /** Null: not known yet, or a guest, who has none. */
  readonly balance: number | null;
  /** Asks the server again. */
  readonly refresh: () => void;
}

export const CoinsContext = createContext<Coins>({ signedIn: false, balance: null, refresh: () => undefined });
