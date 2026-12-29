"use client";

import { useState } from "react";

import type { PartProps } from "./parts";
import type { Body, Deed, Refused } from "./teamsApi";
import type { Press } from "./useTeam";

/** The last press the server did not do. Its words are `refusalText`. */
export interface NotDone {
  readonly deed: Deed;
  readonly refused: Refused;
  /** The name of the team or the person it was about; empty: of nobody alone. */
  readonly about: string;
}

/**
 * The presses of one window, or of one list: each with its sound, once while it is on its way, and why the last one was not
 * done, until the next. `isOnWay`: the page does not show yet what came of such a press; its button is `aria-busy` then, and
 * not disabled, which would take the keyboard's place from it.
 */
export function useDeeds({ press, onWay, playClick }: Pick<PartProps<unknown>, "press" | "onWay" | "playClick">) {
  const [notDone, setNotDone] = useState<NotDone | null>(null);
  return {
    notDone,
    isOnWay: (isIt: (press: Press) => boolean): boolean => onWay.some(isIt),
    act: async <D extends Deed>(deed: D, body: Body<D>, about: string): Promise<boolean> => {
      playClick();
      setNotDone(null);
      const outcome = await press(deed, body);
      if (!outcome.ok) setNotDone({ deed, refused: outcome.refused, about });
      return outcome.ok;
    }
  };
}
export type Deeds = ReturnType<typeof useDeeds>;
