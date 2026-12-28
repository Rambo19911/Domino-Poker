"use client";

import type { social } from "@domino-poker/shared";
import { useRef, useState } from "react";

import { doDeed, type Deed, type Outcome } from "./deeds";

/**
 * What the player can do about one person, one deed at a time: a second press while the first is on its way does nothing.
 * `problem`: what the last one, `deed`, came to; the lists may show it already.
 */
export function useDeed(token: string | null, person: social.Person) {
  const isOnWay = useRef(false);
  const [now, setNow] = useState<{ readonly isBusy: boolean; readonly deed: Deed | null; readonly problem: Outcome | null }>({ isBusy: false, deed: null, problem: null });
  /** Null: another deed is on its way. */
  const send = async (deed: Deed): Promise<Outcome | null> => {
    if (isOnWay.current) return null;
    isOnWay.current = true;
    setNow({ isBusy: true, deed, problem: null });
    const outcome = await doDeed(token, deed, person);
    isOnWay.current = false;
    setNow({ isBusy: false, deed, problem: outcome });
    return outcome;
  };
  return { send, ...now };
}
