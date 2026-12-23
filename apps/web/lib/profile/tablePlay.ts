/** The moment of a table's game that a window opened over it must give way to. */
export interface TablePlay {
  /** The viewer's own turn, named so that no two of a round are the same; null while it is not theirs. */
  readonly ownTurn: string | number | null;
  /** The round being played; null before the game, between two rounds and after the last. */
  readonly round: number | null;
  /** The match has ended: its result is about to be shown, or is. */
  readonly over: boolean;
}

/** The turn's clock, as a window over the table repeats it: it may stand over the seat's own. */
export interface TurnClock {
  /** Whose turn it is; null: the viewer's. */
  readonly name: string | null;
  /** When it runs out, on this device's clock. */
  readonly until: number;
}

export const NOTHING_PLAYED: TablePlay = { ownTurn: null, round: null, over: false };

/**
 * Whether a window opened at the moment `from` stays open now: null when it must close, or the moment
 * to compare with next. A turn that comes to the viewer closes it, and so does the end of the round;
 * the turn it was opened in does not.
 */
export function stillOpen(from: TablePlay, now: TablePlay): TablePlay | null {
  const roundEnded = from.round !== null && now.round !== from.round;
  const turnCame = now.ownTurn !== null && now.ownTurn !== from.ownTurn;
  if (now.over || roundEnded || turnCame) return null;
  return from.round === null && now.round !== null ? { ...from, round: now.round } : from;
}
