import type { SeasonId } from "./store-catalog.js";

/**
 * Which season it is: the one rule the server sells by and the Store shows. Each is three
 * months of UTC, every year, and begins on the first of its first month at 00:00.
 */

export interface Season {
  readonly id: SeasonId;
  /** When the next one begins (ms). */
  readonly endsAt: number;
}

const FROM_DECEMBER: readonly SeasonId[] = ["winter", "spring", "summer", "autumn"];

export function seasonAt(now: number): Season {
  const date = new Date(now);
  // December belongs with the two months after it: 0 for January, 4 for December.
  const quarter = Math.floor((date.getUTCMonth() + 1) / 3);
  return { id: FROM_DECEMBER[quarter % 4]!, endsAt: Date.UTC(date.getUTCFullYear(), quarter * 3 + 2) };
}

/** Whether the goods of `season` are on sale at `now` (ms). */
export function isSeasonOpen(season: SeasonId, now: number): boolean {
  return seasonAt(now).id === season;
}
