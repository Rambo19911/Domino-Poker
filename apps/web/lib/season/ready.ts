import { SEASON_LOOKS, type SeasonId } from "@domino-poker/shared";

import { buildSwitch } from "../buildSwitch";

declare global {
  interface Window {
    /** The seasons a browser test takes for ready, set before the page loads; heard only where `NEXT_PUBLIC_STILL` is on. */
    __seasons?: readonly SeasonId[] | undefined;
  }
}

/** The seasons whose look is ready to be seen. The page asks here, never `SEASON_LOOKS`, so that a browser test can look at one before its release. */
export function readySeasons(): readonly SeasonId[] {
  const named = buildSwitch(process.env.NEXT_PUBLIC_STILL) && typeof window !== "undefined" ? window.__seasons : undefined;
  return named ?? SEASON_LOOKS;
}
