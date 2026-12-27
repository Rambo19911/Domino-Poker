/** The numbers of the daily puzzles. Their coins are `PUZZLE_COINS`. */
export const PUZZLE_CONFIG = {
  /** New ones a day, the same for everybody. */
  aDay: 3,
  /** A position becomes a puzzle when the mistake in it cost so many points, ... */
  leastLoss: 8,
  /** ... so many searches, each on its own, name the same best move, ... */
  searches: 3,
  /** ... and that move is so many points better than the second best. */
  leastLead: 2,
  /** So many right answers bring a title. */
  titleAt: 100
} as const;
