"use client";

import { createContext } from "react";

/** What the player at this screen owns in the store; null until known. */
export interface Owned {
  readonly owned: readonly string[] | null;
  /** Asks the server, once however many ask at a time. */
  readonly load: () => Promise<void>;
}

/** A guest owns nothing. */
export const OwnedContext = createContext<Owned>({ owned: [], load: () => Promise.resolve() });
