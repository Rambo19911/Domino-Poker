"use client";

import { seasonAt, type Season } from "@domino-poker/shared";
import { useEffect, useReducer } from "react";

import type { OwnedAnswer } from "./storeApi";

/** A season, and the clock it is told by. */
export interface SeasonNow extends Season {
  readonly now: () => number;
}

const deviceClock = (): number => Date.now();

export function deviceSeason(): SeasonNow {
  return { ...seasonAt(deviceClock()), now: deviceClock };
}

/** The season the server names: the device's clock may be wrong, so only what it counts from here on is used. */
export function seasonOf({ season, seasonEndsAt, serverNow }: OwnedAnswer): SeasonNow | undefined {
  if (season === undefined || seasonEndsAt === undefined || serverNow === undefined) return undefined;
  const ahead = serverNow - deviceClock();
  return { id: season, endsAt: seasonEndsAt, now: () => deviceClock() + ahead };
}

/** A timer cannot wait for months, and does not count while the computer sleeps. */
const LOOK_AGAIN_MS = 3_600_000;

/** The season now: once the one known has ended, the next, by the rule the server has too. */
export function useSeason(known: SeasonNow | undefined): SeasonNow | undefined {
  const [looks, look] = useReducer((times: number) => times + 1, 0);
  const now = known?.now() ?? 0;
  const season = known === undefined || now < known.endsAt ? known : { ...seasonAt(now), now: known.now };
  const endsAt = season?.endsAt;
  useEffect(() => {
    if (known === undefined || endsAt === undefined) return;
    const timer = setTimeout(look, Math.min(Math.max(endsAt - known.now(), 1), LOOK_AGAIN_MS));
    return () => clearTimeout(timer);
  }, [known, endsAt, looks]);
  return season;
}
