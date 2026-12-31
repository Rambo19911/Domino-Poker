import { DAY_MS, utcDayKey } from "../time/utcDay.js";

/** Which games an account finished, and when. Every kind of game writes its own results; this only reads them. */
export interface FinishedGamesStore {
  /** How many ended in `[from, to)` (ms). */
  countFinishedGames(userId: string, from: number, to: number): Promise<number>;
  /** The UTC days with at least one that ended at `from` (ms) or later, as `yyyymmdd`, the oldest first. */
  listPlayedDays(userId: string, from: number): Promise<readonly string[]>;
  /** How many the server judged itself, ever: at its own tables, none that a browser reported, and none whose end the game played for the account. */
  countServerGames(userId: string): Promise<number>;
}

export function isFinishedGamesStore(value: unknown): value is FinishedGamesStore {
  return typeof value === "object" && value !== null && typeof (value as FinishedGamesStore).countFinishedGames === "function";
}

/** One kind of game: `sql` gives a row for each game the account finished, `game` its name and `at` when it ended. */
interface FinishedGamesPart {
  readonly name: string;
  /** Played at a table of the server. The others are played in the browser, which reports them. */
  readonly atServer: boolean;
  /** Ends inside its WHERE, so that a condition can follow. */
  readonly sql: (user: string) => string;
  /** What must hold besides for a game the server judged to count as the account's. The other counts do not ask it. */
  readonly andAtServer?: string;
}

/**
 * The browser alone says that a game against bots is over, so one that ended sooner is not believed.
 * A round of seven tricks takes 37.4 s even if the player needs no time (see `FASTEST_BOSS_GAME_MS`).
 */
const FASTEST_ROUND_MS = 20_000;

/** A new kind of game adds its part here. The same text runs on both databases. */
export const FINISHED_GAMES: readonly FinishedGamesPart[] = [
  {
    name: "online",
    atServer: true,
    sql: (user) => `
  SELECT id AS game, completed_at AS at FROM player_game_results
   WHERE user_id = ${user} AND mode = 'mp' AND COALESCE(away, 0) = 0`
  },
  {
    name: "bots",
    atServer: false,
    sql: (user) => `
  SELECT id AS game, completed_at AS at FROM player_game_results
   WHERE user_id = ${user} AND mode = 'sp' AND duration_ms >= round_count * ${FASTEST_ROUND_MS}`
  },
  {
    name: "classic",
    atServer: true,
    sql: (user) => `
  SELECT 'classic:' || r.match_id AS game, m.ended_at AS at FROM classic_results r JOIN classic_matches m ON m.id = r.match_id
   WHERE r.user_id = ${user} AND r.outcome = 'finished' AND m.ended_normally = 1`
  },
  {
    name: "cup",
    atServer: true,
    sql: (user) => `
  SELECT 'cup:' || s.cup_id || ':' || s.stage_idx || ':' || s.table_no AS game, t.completed_at AS at FROM cup_seats s
    JOIN cup_tables t ON t.cup_id = s.cup_id AND t.stage_idx = s.stage_idx AND t.table_no = s.table_no
   WHERE s.user_id = ${user} AND s.place IS NOT NULL AND t.state = 'complete'`,
    andAtServer: " AND COALESCE(s.away, 0) = 0"
  },
  {
    name: "league",
    atServer: true,
    // A run belongs to the day it began on, also when its last move is saved in the moment of midnight.
    sql: (user) => `
  SELECT 'league:' || day AS game, CASE WHEN finished_at / ${DAY_MS} = started_at / ${DAY_MS} THEN finished_at ELSE started_at END AS at FROM league_runs
   WHERE user_id = ${user} AND state = 'finished'`
  },
  {
    name: "boss",
    atServer: false,
    sql: (user) => `
  SELECT 'boss:' || id AS game, finished_at AS at FROM boss_tickets WHERE user_id = ${user} AND finished_at IS NOT NULL`
  },
  {
    name: "solo",
    atServer: false,
    sql: (user) => `
  SELECT 'solo:' || id AS game, finished_at AS at FROM solo_games WHERE user_id = ${user} AND finished_at IS NOT NULL`
  },
  {
    name: "pyramid",
    atServer: false,
    sql: (user) => `
  SELECT 'pyramid:' || day AS game, finished_at AS at FROM pyramid_runs WHERE user_id = ${user} AND finished_at IS NOT NULL`
  }
];

const SERVER_GAMES = FINISHED_GAMES.filter((part) => part.atServer).map(
  (part): FinishedGamesPart => ({ ...part, sql: (user) => part.sql(user) + (part.andAtServer ?? "") })
);

/** The parts as one table of `game` and `at`. `user`: the parameter that is the account. */
export function finishedGamesSql(user: "$1" | "?1", parts = FINISHED_GAMES): string {
  return parts.map((part) => part.sql(user)).join("\n  UNION ALL");
}

/** Parameters: the account, from, to. */
export function countFinishedGamesSql(parameter: "$" | "?"): string {
  return `SELECT COUNT(*) AS games FROM (${finishedGamesSql(`${parameter}1`)}) AS g WHERE at >= ${parameter}2 AND at < ${parameter}3`;
}

/** Parameter: the account. */
export function countServerGamesSql(parameter: "$" | "?"): string {
  return `SELECT COUNT(*) AS games FROM (${finishedGamesSql(`${parameter}1`, SERVER_GAMES)}) AS g`;
}

/** Parameters: the account, from. */
export function playedDaysSql(parameter: "$" | "?"): string {
  return `SELECT DISTINCT at / ${DAY_MS} AS day FROM (${finishedGamesSql(`${parameter}1`)}) AS g WHERE at >= ${parameter}2 ORDER BY day`;
}

/** `day`: whole days since 1970. PostgreSQL gives it as text. */
export function rowToPlayedDay({ day }: { readonly day: number | string }): string {
  return utcDayKey(Number(day) * DAY_MS);
}
