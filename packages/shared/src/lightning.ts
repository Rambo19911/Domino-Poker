/**
 * How long a tile that Lightning turned up is on the table before the game moves
 * for anybody, counted from the play of the charged tile. The tile lies open about
 * 1.7 s after that play, and the next one may be that very tile.
 */
export const LIGHTNING_SHOWN_MS = 2_400;

/**
 * A pause before a move that the game makes itself: `pauseMs` as ever, or until the
 * tile has been shown, whichever is longer. `sinceMs`: how long ago the last tile was
 * turned up, undefined if none was. A charged tile that turned nothing up is not one:
 * a longer pause would tell the table of it. Where there is no pause at all, there is none here.
 */
export function pauseAfterStrike(pauseMs: number, sinceMs: number | undefined): number {
  return pauseMs === 0 || sinceMs === undefined ? pauseMs : Math.max(pauseMs, LIGHTNING_SHOWN_MS - sinceMs);
}
