import { avatarKey, type classic, type ListLook } from "@domino-poker/shared";

/**
 * Classic Domino's leaderboard and a person's statistics, as read from
 * `classic_user_stats` (0021) for `GET /classic/leaderboard` and
 * `GET /classic/stats/:userId`. The store ranks and counts; this file turns
 * its rows into the bodies `@domino-poker/shared` describes. Pure.
 */

export interface ClassicStandings {
  /** The leaderboard's first `limit` rows, best first. */
  leaderboard(limit: number): Promise<readonly classic.ClassicLeaderboardEntry[]>;
  /** The account's Classic statistics; `undefined` if there is no such account. */
  stats(userId: string): Promise<classic.ClassicStats | undefined>;
}

/** A leaderboard row as the store reads it, best first: the account's name and avatar, its rated games and wins. */
export interface LeaderRow {
  readonly userId: string;
  readonly displayName: string;
  readonly avatar: string;
  readonly avatarVersion: number;
  readonly games: number;
  readonly wins: number;
}

/** An account's Classic row; zeros for an account that never played. */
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

/** Rows in rank order, and what the people wear by account → the leaderboard: a person by name, avatar and look, never by account. */
export function leaderboardOf(rows: readonly LeaderRow[], looks: ReadonlyMap<string, ListLook>): classic.ClassicLeaderboardEntry[] {
  return rows.map((row, at) => {
    const loadout = looks.get(row.userId);
    return {
      rank: at + 1,
      displayName: row.displayName,
      avatar: avatarKey(row.userId, row.avatar, row.avatarVersion),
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
