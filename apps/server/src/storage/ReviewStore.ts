import type { Seat } from "@domino-poker/core/classic";
import type { KeptOpening, ReviewSummary } from "@domino-poker/shared";

/**
 * A match with all that a replay needs: its seed too, so it stays inside the server.
 *
 * `players`, `lightningSeats`, `eyeTeams` and the events are the stored JSON, as text from SQLite and as a
 * value from PostgreSQL: whoever reads them checks them, so a broken row is that match's trouble only.
 */
export interface ReviewMatchRecord {
  readonly seed: string;
  readonly rounds: number;
  readonly isOver: boolean;
  readonly players: unknown;
  /** `null` for a match from before Lightning. */
  readonly lightningSeats: unknown;
  /** `null` for a match in which nobody has Crystal Eye. */
  readonly eyeTeams: unknown;
}

/** Multiplayer games of Domino Poker, read back once they are over. */
export interface ReviewStore {
  getReviewMatch(matchId: string): Promise<ReviewMatchRecord | undefined>;
  /** Everything that happened in the match, in order; empty for one there is not. */
  getReviewEvents(matchId: string): Promise<readonly unknown[]>;
  /** What was opened with Crystal Eye, in order. Nothing for a match that is still on: then it is a secret. */
  getReviewEyes(matchId: string): Promise<readonly KeptOpening[]>;
  /** The account's finished matches, the latest first. */
  listRecentReviews(userId: string, limit: number): Promise<readonly ReviewSummary[]>;
}

export function isReviewStore(value: unknown): value is ReviewStore {
  return typeof value === "object" && value !== null && typeof (value as ReviewStore).getReviewMatch === "function";
}

type Parameter = "$1" | "?";

export const reviewMatchSql = (matchId: Parameter): string =>
  `SELECT seed, number_of_rounds, finished_at, players_json, lightning_seats, eye_teams FROM matches WHERE match_id = ${matchId}`;

export const reviewEventsSql = (matchId: Parameter): string => `SELECT event_json FROM match_events WHERE match_id = ${matchId} ORDER BY seq`;

export const reviewEyesSql = (matchId: Parameter): string => `
  SELECT e.round, e.seat, e.target_seat, e.side1, e.side2, e.event_seq
    FROM match_eyes e
    JOIN matches m ON m.match_id = e.match_id
   WHERE e.match_id = ${matchId} AND m.finished_at IS NOT NULL
   ORDER BY e.event_seq`;

/** The id of a result is `mp:<match>:<account>`. `idx_pgr_mp_completed` gives the results in this very order. */
export const recentReviewsSql = (userId: Parameter, limit: "$2" | "?"): string => `
  SELECT m.match_id, m.finished_at, m.number_of_rounds, r.placement
    FROM player_game_results r
    JOIN matches m ON m.match_id = substr(r.id, 4, length(r.id) - length(r.user_id) - 4)
   WHERE r.user_id = ${userId} AND r.mode = 'mp' AND m.finished_at IS NOT NULL
   ORDER BY r.completed_at DESC
   LIMIT ${limit}`;

export interface ReviewMatchRow {
  readonly seed: string;
  readonly number_of_rounds: number;
  readonly finished_at: number | string | null;
  readonly players_json: unknown;
  readonly lightning_seats: unknown;
  readonly eye_teams: unknown;
}

export interface ReviewEventRow {
  readonly event_json: unknown;
}

/** PostgreSQL gives the event's number as text. */
export interface ReviewEyeRow {
  readonly round: number;
  readonly seat: Seat;
  readonly target_seat: Seat;
  readonly side1: number;
  readonly side2: number;
  readonly event_seq: number | string;
}

/** PostgreSQL gives a moment as text. */
export interface RecentReviewRow {
  readonly match_id: string;
  readonly finished_at: number | string;
  readonly number_of_rounds: number;
  readonly placement: number;
}

export const rowToReviewMatch = (row: ReviewMatchRow): ReviewMatchRecord => ({
  seed: row.seed,
  rounds: row.number_of_rounds,
  isOver: row.finished_at !== null,
  players: row.players_json,
  lightningSeats: row.lightning_seats,
  eyeTeams: row.eye_teams
});

export const rowToOpening = (row: ReviewEyeRow): KeptOpening => ({
  round: row.round,
  by: row.seat,
  target: row.target_seat,
  tile: { side1: row.side1, side2: row.side2 },
  afterEvent: Number(row.event_seq)
});

export const rowToReviewSummary = (row: RecentReviewRow): ReviewSummary => ({
  matchId: row.match_id,
  finishedAt: Number(row.finished_at),
  rounds: row.number_of_rounds,
  placement: row.placement
});
