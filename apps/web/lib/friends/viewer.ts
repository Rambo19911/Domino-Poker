"use client";

import type { PublicKey } from "@domino-poker/shared";
import { useSyncExternalStore } from "react";

import { Kept } from "../social/Kept";

/** The account at this screen. */
export interface Viewer {
  readonly token: string;
  /** What others know it by: a card with this key is the player's own. */
  readonly key: PublicKey;
}

/** Who looks at the page, for what opens anywhere and is not told by the screen around it. Null: a guest, or not known yet. */
class WhoLooks extends Kept<Viewer | null> {
  constructor() {
    super(null);
  }

  is(who: Viewer | null): void {
    this.become(who);
  }
}

export const viewer = new WhoLooks();

const nobody = (): null => null;

export const useViewer = (): Viewer | null => useSyncExternalStore(viewer.subscribe, viewer.get, nobody);
