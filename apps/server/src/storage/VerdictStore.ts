import { league } from "@domino-poker/shared";
import { z } from "zod";

import { integer } from "../cup/cupRows.js";
import { DAY_MS, dayStartOf } from "../time/utcDay.js";
import { holdAccounts, rowsOf, type Script, type ScriptRunner, type Statement } from "./script.js";

/** One player's finished game. */
export interface UnjudgedGame {
  /** In the league `league:<day>`: every account has a game of its own on a day. */
  readonly matchId: string;
  readonly userId: string;
  /** In the week the game counts for: a game of the league counts for its own day, also when its last tile fell after midnight. */
  readonly finishedAt: number;
  /** The day of a game of the league, `null` for one of the rooms. */
  readonly leagueDay: string | null;
}

/** What the Analyst says of a player's game, in whole points. */
export interface Verdict {
  readonly rounds: number;
  readonly lost: number;
  readonly findings: object;
}

export interface SavedVerdict {
  /** The version of the engine that looked last. */
  readonly engine: number;
  readonly state: "done" | "failed";
  /** How often this engine has looked. */
  readonly attempts: number;
  /** After a failure those of the engine before, or 0. */
  readonly rounds: number;
  readonly lost: number;
  /** As they were saved, unchecked. `null`: this engine has failed, or the game is old and they were forgotten. */
  readonly findings: unknown;
}

export interface WeekTotal {
  readonly userId: string;
  readonly rounds: number;
  readonly lost: number;
}

/**
 * What the Analyst found in the finished games of the rooms of Domino Poker and of the league (migration 0050). The queue is
 * the games without a verdict of this engine or a newer one, so nothing has to be put into it and nothing gets lost.
 */
export class VerdictStore {
  constructor(private readonly db: ScriptRunner) {}

  /** The game to judge now. Given again until its verdict is saved, or `ATTEMPTS` failures are. */
  async nextUnjudged(now: number, engine: number): Promise<UnjudgedGame | undefined> {
    const [game] = await this.db.runScript(rowsOf(unjudgedRow, nextUnjudged(now, engine)), () => true);
    return game;
  }

  async countUnjudged(now: number, engine: number): Promise<number> {
    const { sql, values } = unjudged(now, engine);
    const [row] = await this.db.runScript(rowsOf(z.object({ games: integer }), { sql: `SELECT COUNT(*) AS games ${sql}`, values }), () => true);
    return row!.games;
  }

  /** `null`: the game could not be judged. What a newer engine has said, and what this one has found already, stays as it is. */
  saveVerdict(game: UnjudgedGame, engine: number, verdict: Verdict | null, now: number): Promise<void> {
    return this.db.runScript(saveVerdict(game, engine, verdict, now), () => true);
  }

  async findVerdict(matchId: string, userId: string): Promise<SavedVerdict | undefined> {
    const sql = `SELECT engine, state, attempts, rounds, lost, findings FROM match_verdicts WHERE match_id = @1 AND user_id = @2`;
    const [verdict] = await this.db.runScript(rowsOf(verdictRow, { sql, values: [matchId, userId] }), () => true);
    return verdict;
  }

  /** Of each account with a judged round in the week, in no particular order. `week`: as `weekOf` names it. */
  weekTotals(week: string): Promise<readonly WeekTotal[]> {
    const sql = `SELECT user_id, SUM(rounds) AS rounds, SUM(lost) AS lost FROM match_verdicts WHERE week = @1 GROUP BY user_id HAVING SUM(rounds) > 0`;
    return this.db.runScript(rowsOf(totalRow, { sql, values: [week] }), () => true);
  }

  /** Of the games finished before this moment. Their numbers stay. */
  forgetFindings(before: number): Promise<void> {
    return this.db.runScript(forgetFindings(before), () => true);
  }
}

/** So often each engine tries a game it cannot judge. */
const ATTEMPTS = 3;

/**
 * The games that wait, as `g`: those of this week, and on Monday those of last week too, for Sunday's game of the league can be
 * looked at only when its day is over. Before that its review would tell others the tiles.
 *
 * The id of a result is `mp:<match>:<account>`. A match without its end cannot be read yet.
 */
function unjudged(now: number, engine: number): { readonly sql: string; readonly values: readonly (string | number)[] } {
  const firstDay = league.weekOf(now - DAY_MS);
  return {
    sql: `
  FROM (
    SELECT m.match_id, r.user_id, r.completed_at AS finished_at, r.round_count AS rounds, NULL AS league_day
      FROM player_game_results r
      JOIN matches m ON m.match_id = substr(r.id, 4, length(r.id) - length(r.user_id) - 4)
     WHERE r.mode = 'mp' AND r.completed_at >= @1 AND m.finished_at IS NOT NULL
    UNION ALL
    SELECT 'league:' || day, user_id, CASE WHEN finished_at / ${DAY_MS} = started_at / ${DAY_MS} THEN finished_at ELSE started_at END,
           ${league.LEAGUE_CONFIG.rounds}, day
      FROM league_runs
     WHERE state = 'finished' AND day >= @2 AND day < @3
  ) AS g
 WHERE NOT EXISTS (
    SELECT 1 FROM match_verdicts v
     WHERE v.match_id = g.match_id AND v.user_id = g.user_id
       AND (v.engine > @4 OR (v.engine = @4 AND (v.state = 'done' OR v.attempts >= ${ATTEMPTS}))))`,
    values: [dayStartOf(firstDay), firstDay, league.dayOf(now), engine]
  };
}

/**
 * Last week first, for it leaves the queue on Tuesday; then what was tried least often, for one that can not be judged holds
 * up all others with each attempt; then what is quickly done, then who has waited longest.
 */
export function nextUnjudged(now: number, engine: number): Statement {
  const { sql, values } = unjudged(now, engine);
  return {
    sql: `SELECT g.match_id, g.user_id, g.finished_at, g.league_day ${sql}
 ORDER BY CASE WHEN g.finished_at < @5 THEN 0 ELSE 1 END,
          COALESCE((SELECT v.attempts FROM match_verdicts v WHERE v.match_id = g.match_id AND v.user_id = g.user_id AND v.engine = @4), 0), g.rounds, g.finished_at, g.match_id, g.user_id LIMIT 1`,
    values: [...values, dayStartOf(league.weekOf(now))]
  };
}

const unjudgedRow = z
  .object({ match_id: z.string(), user_id: z.string(), finished_at: integer, league_day: z.string().nullable() })
  .transform((row): UnjudgedGame => ({ matchId: row.match_id, userId: row.user_id, finishedAt: row.finished_at, leagueDay: row.league_day }));

/** Nothing is written for an account that was deleted while its game was looked at. */
function* saveVerdict({ matchId, userId, finishedAt }: UnjudgedGame, engine: number, verdict: Verdict | null, now: number): Script<void> {
  if ((yield* holdAccounts([userId])).size === 0) return;
  const { state, rounds, lost, findings } =
    verdict === null ? { state: "failed", rounds: 0, lost: 0, findings: null } : { ...verdict, state: "done", findings: JSON.stringify(verdict.findings) };
  yield {
    sql: `INSERT INTO match_verdicts (match_id, user_id, week, finished_at, engine, state, attempts, rounds, lost, findings, made_at)
          VALUES (@1, @2, @3, @4, @5, @6, 1, @7, @8, @9, @10)
          ON CONFLICT (match_id, user_id) DO UPDATE
          SET engine = excluded.engine, state = excluded.state, findings = excluded.findings, made_at = excluded.made_at,
              attempts = CASE WHEN match_verdicts.engine = excluded.engine THEN match_verdicts.attempts + 1 ELSE 1 END,
              rounds = CASE WHEN excluded.state = 'done' THEN excluded.rounds ELSE match_verdicts.rounds END,
              lost = CASE WHEN excluded.state = 'done' THEN excluded.lost ELSE match_verdicts.lost END
          WHERE match_verdicts.engine < excluded.engine OR (match_verdicts.engine = excluded.engine AND match_verdicts.state = 'failed')`,
    values: [matchId, userId, league.weekOf(finishedAt), finishedAt, engine, state, rounds, lost, findings, now]
  };
}

/** JSON comes back from PostgreSQL read already, and from SQLite as its text. */
const json = z.unknown().transform((value): unknown => (typeof value === "string" ? JSON.parse(value) : value));
const verdictRow = z.object({ engine: z.number(), state: z.enum(["done", "failed"]), attempts: z.number(), rounds: z.number(), lost: z.number(), findings: json });

const totalRow = z
  .object({ user_id: z.string(), rounds: integer, lost: integer })
  .transform((row): WeekTotal => ({ userId: row.user_id, rounds: row.rounds, lost: row.lost }));

function* forgetFindings(before: number): Script<void> {
  yield { sql: `UPDATE match_verdicts SET findings = NULL WHERE finished_at < @1 AND findings IS NOT NULL`, values: [before] };
}
