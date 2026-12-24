import type { Rules } from "@domino-poker/core/classic";
import { publicAvatarKey, type classic, type ListLook, type PublicKey } from "@domino-poker/shared";
import { z } from "zod";

/**
 * The leaderboard and a person's statistics in Classic Domino, or in All
 * Fives, as read from `classic_user_stats` (0021) or `fives_user_stats` (0035)
 * for `GET /classic/leaderboard` and `GET /classic/stats/me`. The store ranks
 * and counts; this file turns its rows into the bodies `@domino-poker/shared`
 * describes. Pure.
 */

/** Which game's standings: from an address, or from a match's row. */
export const rulesSchema = z.enum(["classic", "fives"] satisfies Rules[]);

export interface ClassicStandings {
  /** The leaderboard's first `limit` rows, best first. */
  leaderboard(limit: number, rules: Rules): Promise<readonly classic.ClassicLeaderboardEntry[]>;
  /** The account's statistics in that game; `undefined` if there is no such account. */
  stats(userId: string, rules: Rules): Promise<classic.ClassicStats | undefined>;
}

/** A leaderboard row as the store reads it, best first: the account, its name and avatar, its rated games and wins. */
export interface LeaderRow {
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly displayName: string;
  readonly avatar: string;
  readonly avatarVersion: number;
  readonly games: number;
  readonly wins: number;
}

/** An account's row in one game; zeros for an account that never played. */
export interface StatsRow {
  readonly games: number;
  readonly places: readonly [number, number, number, number];
  readonly points: number;
  readonly roundsWon: number;
  readonly ratedGames: number;
  readonly ratedWins: number;
}

export function winRate(wins: number, games: number): number {
  return games === 0 ? 0 : wins / games;
}

/** Rows in rank order, and what the people wear by account → the leaderboard: a person by public key, name, avatar and look, never by account id. */
export function leaderboardOf(rows: readonly LeaderRow[], looks: ReadonlyMap<string, ListLook>): classic.ClassicLeaderboardEntry[] {
  return rows.map((row, at) => {
    const loadout = looks.get(row.userId);
    return {
      rank: at + 1,
      publicKey: row.publicKey,
      displayName: row.displayName,
      avatar: publicAvatarKey(row.publicKey, row.avatar, row.avatarVersion),
      ...(loadout !== undefined ? { loadout } : {}),
      games: row.games,
      wins: row.wins,
      winRate: winRate(row.wins, row.games)
    };
  });
}

/** Every game counts here, rated or not; a win is a 1st place. */
export function statsOfRow(row: StatsRow): classic.ClassicStats {
  const wins = row.places[0];
  return {
    games: row.games,
    wins,
    winRate: winRate(wins, row.games),
    points: row.points,
    roundsWon: row.roundsWon,
    places: [...row.places],
    rated: { games: row.ratedGames, wins: row.ratedWins }
  };
}
