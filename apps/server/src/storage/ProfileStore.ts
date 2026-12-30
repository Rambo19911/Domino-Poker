import { CRYSTAL_KEEPERS, type ProfileChoice, type PublicKey, type TeamOnCard } from "@domino-poker/shared";

import { patronBadgeSql } from "./PatronStore.js";
import { ratedGamesSql } from "./PlayerStatsStore.js";

/** An account as its profile needs it: what others see it by, what its owner chose, and what its trophies are told from. */
export interface ProfileRecord extends ProfileChoice {
  readonly userId: string;
  readonly username: string;
  /** The preset's id, or `custom`. */
  readonly avatar: string;
  /** When the account last changed (ms). */
  readonly avatarVersion: number;
  /** Multiplayer Domino Poker, as the leaderboard counts it. */
  readonly games: number;
  readonly wins: number;
  readonly classicWins: number;
  readonly ratedClassicWins: number;
  /** First places in cups that are settled. */
  readonly cupsWon: number;
  /** The most rated multiplayer games ever won, in 1st place, one after the other. */
  readonly longestWinRun: number;
  /** Gave to a cup that is not paid yet: wears the badge. */
  readonly patron: boolean;
  /** The one they are in. */
  readonly team: TeamOnCard | null;
  /** Ever, whatever has become of the team since. */
  readonly hasFoundedTeam: boolean;
  /** The levels of `CRYSTAL_KEEPERS` whose trophy they keep, whatever team it was in. */
  readonly keptLevels: readonly number[];
}

/** What each account chose to show (migration 0027), read together with what there is to show. */
export interface ProfileStore {
  /** The account with this public key; `undefined` when there is none. */
  getProfileByKey(key: PublicKey): Promise<ProfileRecord | undefined>;
  getProfileOf(userId: string): Promise<ProfileRecord | undefined>;
  /** Takes the place of the account's earlier choice. */
  putProfileChoice(userId: string, choice: ProfileChoice): Promise<void>;
}

export function isProfileStore(value: unknown): value is ProfileStore {
  return typeof value === "object" && value !== null && typeof (value as ProfileStore).getProfileByKey === "function";
}

/** Whether the account ever paid for a team. Its own books say so for as long as it is there: the team may go to others, be closed or forget. */
const foundedTeamSql = (user: string): string => `EXISTS (SELECT 1 FROM coin_ledger l WHERE l.user_id = ${user} AND l.reason = 'team_create')`;

const keepsSql = (user: string): string =>
  CRYSTAL_KEEPERS.levels.map((level) => `EXISTS (SELECT 1 FROM crystal_keepers k WHERE k.user_id = ${user} AND k.level = ${level}) AS keeps_${level}`).join(", ");

/** One statement for all of it, the same in both dialects. `column`: what the account is found by. */
export function profileSql(column: "id" | "public_key", parameter: "$1" | "?"): string {
  // Each win has as many lost games before it as the other wins of its run, and as no win outside it.
  return `
    SELECT u.id, u.username, u.avatar, u.updated_at, p.public_stats, p.showcase,
           s.games_played, s.wins, c.place1, c.rated_wins,
           (SELECT COUNT(*) FROM cup_entries e JOIN cups k ON k.id = e.cup_id
             WHERE e.user_id = u.id AND e.final_place = 1 AND k.state = 'paid') AS cups_won,
           (SELECT MAX(run) FROM (
              SELECT COUNT(*) AS run FROM (
                SELECT r.placement, SUM(CASE WHEN r.placement = 1 THEN 0 ELSE 1 END) OVER (ORDER BY r.completed_at, r.id) AS lost_before
                  FROM (${ratedGamesSql("u.id")}) rated JOIN player_game_results r ON r.id = rated.id) games
               WHERE placement = 1 GROUP BY lost_before) runs) AS longest_win_run,
           ${patronBadgeSql("u.id")} AS patron,
           t.name AS team_name, t.tag AS team_tag, t.crest AS team_crest,
           ${foundedTeamSql("u.id")} AS founded_team, ${keepsSql("u.id")}
      FROM users u
      LEFT JOIN user_profile p ON p.user_id = u.id
      LEFT JOIN user_stats s ON s.user_id = u.id
      LEFT JOIN classic_user_stats c ON c.user_id = u.id
      LEFT JOIN team_members m ON m.user_id = u.id
      LEFT JOIN teams t ON t.id = m.team_id
     WHERE u.${column} = ${parameter}`;
}

/** `null`: the account has no row of that kind. PostgreSQL gives counts as text, SQLite a truth value as 0 or 1. */
export interface ProfileRow {
  readonly id: string;
  readonly username: string;
  readonly avatar: string;
  readonly updated_at: number | string;
  readonly public_stats: boolean | number | null;
  readonly showcase: string | null;
  readonly games_played: number | null;
  readonly wins: number | null;
  readonly place1: number | null;
  readonly rated_wins: number | null;
  readonly cups_won: number | string;
  readonly longest_win_run: number | string | null;
  readonly patron: boolean | number;
  readonly team_name: string | null;
  readonly team_tag: string | null;
  readonly team_crest: string | null;
  readonly founded_team: boolean | number;
  readonly [keeps: `keeps_${number}`]: boolean | number;
}

function teamOf({ team_name: name, team_tag: tag, team_crest: crest }: ProfileRow): TeamOnCard | null {
  return name === null || tag === null || crest === null ? null : { name, tag, crest };
}

export function rowToProfile(row: ProfileRow): ProfileRecord {
  return {
    userId: row.id,
    username: row.username,
    avatar: row.avatar,
    avatarVersion: Number(row.updated_at),
    publicStats: Boolean(row.public_stats ?? true),
    showcase: row.showcase === null ? null : (JSON.parse(row.showcase) as string[]),
    games: row.games_played ?? 0,
    wins: row.wins ?? 0,
    classicWins: row.place1 ?? 0,
    ratedClassicWins: row.rated_wins ?? 0,
    cupsWon: Number(row.cups_won),
    longestWinRun: Number(row.longest_win_run ?? 0),
    patron: Boolean(row.patron),
    team: teamOf(row),
    hasFoundedTeam: Boolean(row.founded_team),
    keptLevels: CRYSTAL_KEEPERS.levels.filter((level) => Boolean(row[`keeps_${level}`]))
  };
}
