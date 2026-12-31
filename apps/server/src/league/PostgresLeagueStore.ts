import { randomBytes, randomInt, randomUUID } from "node:crypto";

import { league, type PublicKey } from "@domino-poker/shared";
import type { Pool } from "pg";
import { z } from "zod";

import { avatarOf, integer, personColumns } from "../cup/cupRows.js";
import { CONNECT_TIMEOUT_MS, QUERY_TIMEOUT_MS } from "../cup/PostgresCupStore.js";
import type { RatedGame } from "../storage/OutcomeRecorder.js";
import { layCoins } from "../storage/ParcelStore.js";
import { openPool } from "../storage/pgPool.js";
import { inTransaction } from "../storage/PostgresStorage.js";
import { readKeyedRows } from "../storage/publicKey.js";
import { statementSql, type Script } from "../storage/script.js";
import {
  dayScore,
  type BotDay,
  type Closing,
  type Counting,
  type DayBots,
  type FinishedRun,
  type GroupMember,
  type Joining,
  type EndedWeek,
  type FinishedLeagueRun,
  type LeagueCareer,
  type LeagueDay,
  type LeagueGroup,
  type LeagueRun,
  type LeagueStore,
  type PastGame,
  type PlayerRecord,
  type RunSave,
  type RunStart
} from "./LeagueStore.js";

/**
 * `LeagueStore` in PostgreSQL, on a small pool of its own, like the cup's. Rows are parsed here, once.
 *
 * The locks are taken in one order: the week, then accounts ascending, then their rows. Joining and
 * closing hold the week, so the draw of a group sees all who came before, and a closing sees a week
 * nobody can enter any more. A game in the rooms that moves ratings holds it too: so neither another one
 * nor a closing reads a rating that is about to change. The deletion of an account takes the account
 * before its rows as well.
 */

const POOL_SIZE = 4;

/** The pool, or one connection in a transaction. */
interface Db {
  query(sql: string, values?: readonly unknown[]): Promise<{ readonly rows: readonly unknown[]; readonly rowCount: number | null }>;
}

async function read<T>(db: Db, row: z.ZodType<T>, sql: string, values: readonly unknown[]): Promise<readonly T[]> {
  return (await db.query(sql, values)).rows.map((raw) => row.parse(raw));
}

const json = <T>(shape: z.ZodType<T>) =>
  z
    .string()
    .transform((text): unknown => JSON.parse(text))
    .pipe(shape);
const words = json(z.array(z.string()));
const seed = z.string().regex(/^[0-9a-f]{64}$/u);
const flag = integer.pipe(z.union([z.literal(0), z.literal(1)])).transform((value) => value === 1);
const bandList = json(z.array(z.object({ from: z.number().int(), to: z.number().int(), expected: z.number().int() })));
const dayBots = json(z.partialRecord(z.enum([...league.MARKED_BOTS, "server"]), z.number().int()));

const placeRow = z.object({ group_id: z.string(), level: integer }).transform((row): Joining => ({ status: "in", groupId: row.group_id, level: row.level }));
const levelRow = z.object({ level: integer });
const openWeekRow = z.object({ bands: bandList });
const openGroupRow = z.object({ id: z.string(), nr: integer, people: integer });
const groupRow = z.object({ seed: seed.transform((hex) => Buffer.from(hex, "hex")) });
const dealers = json(z.array(z.number().int().min(0).max(3)));
const dayRow = z.object({ seed, dealers });

const runRow = z
  .object({ user_id: z.string(), day: z.string(), group_id: z.string(), lightning: flag, eye: flag, actions: words, hints: words, rev: integer, started_at: integer })
  .and(
    z.discriminatedUnion("state", [
      z.object({ state: z.literal("playing") }),
      z.object({ state: z.literal("expired") }),
      z.object({ state: z.literal("finished"), points: integer, finished_at: integer })
    ])
  )
  .transform(
    (row): LeagueRun => ({
      userId: row.user_id,
      day: row.day,
      groupId: row.group_id,
      lightning: row.lightning,
      eye: row.eye,
      startedAt: row.started_at,
      actions: row.actions,
      hints: row.hints,
      rev: row.rev,
      ...(row.state === "finished" ? { state: row.state, points: row.points, finishedAt: row.finished_at } : { state: row.state })
    })
  );

const finishedRunRow = z
  .object({ day: z.string(), points: integer, finished_at: integer })
  .transform((row): Pick<FinishedLeagueRun, "day" | "points" | "finishedAt"> => ({ day: row.day, points: row.points, finishedAt: row.finished_at }));
const dayBotsRow = z.object({ day: z.string(), bots: dayBots }).transform((row): readonly [string, DayBots] => [row.day, row.bots]);
const levels = z.array(z.number().int());
const botDayRow = z
  .object({ group_id: z.string(), day: z.string(), seed, dealers, bots: dayBots.nullable(), levels, finished_levels: levels })
  .transform((row): BotDay => ({ groupId: row.group_id, day: row.day, seed: row.seed, dealers: row.dealers, bots: row.bots ?? {}, levels: row.levels, finishedLevels: row.finished_levels }));
const finishedRow = z
  .object({ user_id: z.string(), level: integer, points: integer, bots: dayBots.nullable() })
  .transform((row): FinishedRun => ({ userId: row.user_id, level: row.level, points: row.points, bots: row.bots ?? {} }));
const memberRow = z
  .object({ ...personColumns, username: z.string(), level: integer, days: z.record(z.string(), z.number().int()).nullable(), has_played_today: z.boolean() })
  .transform(
    (row): GroupMember => ({
      userId: row.user_id,
      publicKey: row.public_key,
      name: row.username,
      avatar: avatarOf(row),
      level: row.level,
      days: new Map(Object.entries(row.days ?? {})),
      hasPlayedToday: row.has_played_today
    })
  );

const ratingRow = z
  .object({ user_id: z.string(), week: z.string(), before: integer, online: integer, league: integer })
  .transform((row): league.RatingWeek => ({ userId: row.user_id, week: row.week, before: row.before, online: row.online, league: row.league }));
const careerRow = z.object({ level: integer, best_level: integer, away: integer, shown_week: z.string().nullable() });
const bestRow = careerRow.pick({ best_level: true });
const weekRow = z.object({ week: z.string() }).transform((row) => row.week);
const countingRow = z.object({ is_counting: z.boolean() });
const endedRow = z
  .object({
    week: z.string(),
    level: integer,
    new_level: integer,
    days: integer,
    points: integer,
    place: integer,
    people: integer,
    best_before: integer.nullable(),
    top_weeks: integer,
    rating: ratingRow.nullable()
  })
  .transform(
    (row): EndedWeek => ({
      week: row.week,
      level: row.level,
      newLevel: row.new_level,
      days: row.days,
      points: row.points,
      place: row.place,
      people: row.people,
      bestBefore: row.best_before,
      topWeeks: row.top_weeks,
      rating: row.rating
    })
  );
const playerRow = z
  .object({ user_id: z.string(), level: integer.nullable(), best_level: integer.nullable() })
  .transform(({ user_id: userId, level, best_level: bestLevel }) => ({ userId, league: level === null || bestLevel === null ? null : { level, bestLevel } }));

const accountRow = z.object({ id: z.string() }).transform((row) => row.id);
const moveRow = z.object({ rating_before: integer, rating_after: integer }).transform((row): league.RatingMove => ({ now: row.rating_after, change: row.rating_after - row.rating_before }));
/** A seat of somebody with an account; without a `place` when that is not in the database. */
const seatRow = z.object({ userId: z.string(), place: z.number().int().nullable(), hasLeft: z.boolean() });
const keptGameRow = z.object({ match_id: z.string(), finished_at: integer, seats: z.array(seatRow) });

/** The account's entry in the week, and whether its own game of today is over. `$1` account, `$2` week, `$3` today. */
const ME_SQL = `
  WITH me AS (
    SELECT e.group_id, EXISTS (SELECT 1 FROM league_runs r WHERE r.user_id = e.user_id AND r.day = $3 AND r.state <> 'playing') AS is_over
      FROM league_entries e WHERE e.user_id = $1 AND e.week = $2)`;

export class PostgresLeagueStore implements LeagueStore {
  constructor(private readonly pool: Pool) {}

  /** The tables must exist already: the storage layer runs the migrations at boot. */
  static open(connectionString: string): PostgresLeagueStore {
    const pool = openPool({ connectionString, max: POOL_SIZE, connectionTimeoutMillis: CONNECT_TIMEOUT_MS, query_timeout: QUERY_TIMEOUT_MS });
    // An idle connection that breaks must not take the process down; the next query reconnects.
    pool.on("error", () => undefined);
    return new PostgresLeagueStore(pool);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async join(userId: string, now: number): Promise<Joining> {
    const week = league.weekOf(now);
    return (await placeOf(this.pool, week, userId)) ?? inTransaction(this.pool, (client) => takePlace(client, week, userId, now));
  }

  async openDay(groupId: string, day: string): Promise<LeagueDay> {
    const [group] = await read(this.pool, groupRow, `SELECT seed FROM league_groups WHERE id = $1`, [groupId]);
    const groupSeed = group!.seed;
    await this.pool.query(`INSERT INTO league_days (group_id, day, seed, dealers) VALUES ($1, $2, $3, $4) ON CONFLICT (group_id, day) DO NOTHING`, [
      groupId,
      day,
      league.daySeed(groupSeed, day),
      JSON.stringify(league.dayDealers(groupSeed, day))
    ]);
    return this.madeDay(groupId, day);
  }

  /** The game of the group on a day that is there already. */
  private async madeDay(groupId: string, day: string): Promise<LeagueDay> {
    const [made] = await read(this.pool, dayRow, `SELECT seed, dealers FROM league_days WHERE group_id = $1 AND day = $2`, [groupId, day]);
    return { groupId, day, ...made! };
  }

  async openRun(start: RunStart): Promise<LeagueRun> {
    await this.pool.query(
      `INSERT INTO league_runs (user_id, day, group_id, state, lightning, eye, actions, hints, started_at) VALUES ($1, $2, $3, 'playing', $4, $5, '[]', '[]', $6)
       ON CONFLICT (user_id, day) DO NOTHING`,
      [start.userId, start.day, start.groupId, Number(start.lightning), Number(start.eye), start.startedAt]
    );
    return (await this.runOn(start.userId, start.day))!;
  }

  async runOn(userId: string, day: string): Promise<LeagueRun | undefined> {
    const [run] = await read(
      this.pool,
      runRow,
      `SELECT user_id, day, group_id, state, lightning, eye, actions, hints, rev, started_at, finished_at, points FROM league_runs WHERE user_id = $1 AND day = $2`,
      [userId, day]
    );
    return run;
  }

  async saveRun({ userId, day, rev, actions, hints, end }: RunSave): Promise<boolean> {
    const saved = await this.pool.query(
      `UPDATE league_runs SET actions = $4, hints = $5, rev = rev + 1, state = $6, points = $7, finished_at = $8
        WHERE user_id = $1 AND day = $2 AND rev = $3 AND state = 'playing'`,
      [userId, day, rev, JSON.stringify(actions), JSON.stringify(hints), end === undefined ? "playing" : "finished", end?.points, end?.at]
    );
    return saved.rowCount === 1;
  }

  finishedRuns(userId: string, limit: number): Promise<readonly Pick<FinishedLeagueRun, "day" | "points" | "finishedAt">[]> {
    return read(this.pool, finishedRunRow, `SELECT day, points, finished_at FROM league_runs WHERE user_id = $1 AND state = 'finished' ORDER BY day DESC LIMIT $2`, [userId, limit]);
  }

  async pastGame(userId: string, day: string, now: number): Promise<PastGame | undefined> {
    // Asked before anything is read: no tile of a day that is not over leaves the store for this.
    if (day >= league.dayOf(now)) return undefined;
    const run = await this.runOn(userId, day);
    return run?.state === "finished" ? { run, game: await this.madeDay(run.groupId, day) } : undefined;
  }

  async expireRuns(now: number): Promise<void> {
    await expireBefore(this.pool, league.dayOf(now));
  }

  async saveBots(groupId: string, day: string, results: DayBots): Promise<void> {
    await this.pool.query(
      `UPDATE league_days SET bots = ($3::jsonb || COALESCE(bots, '{}')::jsonb)::text
        WHERE group_id = $1 AND day = $2 AND NOT COALESCE(bots::jsonb ? 'server', FALSE)`,
      [groupId, day, JSON.stringify(results)]
    );
  }

  daysWithoutBots(): Promise<readonly BotDay[]> {
    return read(
      this.pool,
      botDayRow,
      `SELECT d.group_id, d.day, d.seed, d.dealers, d.bots,
              ARRAY(SELECT DISTINCT e.level FROM league_entries e WHERE e.group_id = d.group_id) AS levels,
              ARRAY(SELECT DISTINCT e.level FROM league_runs r JOIN league_entries e ON e.user_id = r.user_id AND e.group_id = r.group_id
                     WHERE r.group_id = d.group_id AND r.day = d.day AND r.state = 'finished') AS finished_levels
         FROM league_weeks w JOIN league_groups g ON g.week = w.week JOIN league_days d ON d.group_id = g.id
        WHERE w.state = 'open' AND NOT COALESCE(d.bots::jsonb ? 'server' OR d.bots::jsonb ?& $1::text[], FALSE)
        ORDER BY d.day DESC, d.group_id`,
      [league.MARKED_BOTS]
    );
  }

  finishedOn(groupId: string, day: string): Promise<readonly FinishedRun[]> {
    return read(
      this.pool,
      finishedRow,
      `SELECT e.user_id, e.level, r.points, d.bots
         FROM league_runs r
         JOIN league_entries e ON e.user_id = r.user_id AND e.group_id = r.group_id
         JOIN league_days d ON d.group_id = r.group_id AND d.day = r.day
        WHERE r.group_id = $1 AND r.day = $2 AND r.state = 'finished'
        ORDER BY e.user_id`,
      [groupId, day]
    );
  }

  async groupOf(userId: string, now: number): Promise<LeagueGroup | undefined> {
    const who = [userId, league.weekOf(now), league.dayOf(now)];
    const members = await readKeyedRows(
      this.pool,
      `${ME_SQL}
       SELECT e.user_id, u.public_key, u.username, u.avatar, u.updated_at AS avatar_version, e.level,
              (SELECT json_object_agg(r.day, r.points) FROM league_runs r
                WHERE r.user_id = e.user_id AND r.group_id = e.group_id AND r.state = 'finished' AND (r.day < $3 OR me.is_over)) AS days,
              EXISTS (SELECT 1 FROM league_runs t WHERE t.user_id = e.user_id AND t.day = $3 AND t.state = 'finished') AS has_played_today
         FROM me JOIN league_entries e ON e.group_id = me.group_id JOIN users u ON u.id = e.user_id
        ORDER BY e.joined_at, e.user_id`,
      who
    );
    if (members.length === 0) return undefined;
    const bots = await read(
      this.pool,
      dayBotsRow,
      `${ME_SQL}
       SELECT d.day, d.bots FROM me JOIN league_days d ON d.group_id = me.group_id WHERE d.bots IS NOT NULL AND (d.day < $3 OR me.is_over)`,
      who
    );
    return { members: members.map((row) => memberRow.parse(row)), bots: new Map(bots) };
  }

  async careerOf(userId: string, now: number): Promise<LeagueCareer | "counting"> {
    // Asked first: what is read after it is what the closing has left behind.
    const [state] = await read(
      this.pool,
      countingRow,
      `SELECT EXISTS (SELECT 1 FROM league_weeks) AND NOT EXISTS (SELECT 1 FROM league_weeks WHERE week = $1 AND state = 'open') AS is_counting`,
      [league.weekOf(now)]
    );
    if (state!.is_counting) return "counting";
    const [player] = await read(this.pool, careerRow, `SELECT level, best_level, away, shown_week FROM league_players WHERE user_id = $1`, [userId]);
    if (player === undefined) return { level: 1, bestLevel: 1, away: 0, shownWeek: null, last: null, missed: [] };
    const last = await lastWeekOf(this.pool, userId);
    const missed = last === null ? [] : await read(this.pool, weekRow, `SELECT week FROM league_weeks WHERE state = 'closed' AND absent_fall = 1 AND week > $1 ORDER BY week`, [last.week]);
    return { level: player.level, bestLevel: player.best_level, away: player.away, shownWeek: player.shown_week, last, missed };
  }

  async bestLevelOf(userId: string): Promise<number> {
    const [player] = await read(this.pool, bestRow, `SELECT best_level FROM league_players WHERE user_id = $1`, [userId]);
    return player?.best_level ?? 0;
  }

  async sawWeek(userId: string, week: string): Promise<void> {
    await this.pool.query(
      `UPDATE league_players SET shown_week = $2
        WHERE user_id = $1 AND COALESCE(shown_week, '') < $2 AND EXISTS (SELECT 1 FROM league_weeks WHERE week = $2 AND state = 'closed')`,
      [userId, week]
    );
  }

  async playerOf(key: PublicKey, askedBy: string): Promise<PlayerRecord | undefined> {
    const [player] = await read(
      this.pool,
      playerRow,
      `SELECT u.id AS user_id, p.level, p.best_level FROM users u LEFT JOIN league_players p ON p.user_id = u.id WHERE u.public_key = $1`,
      [key]
    );
    if (player === undefined) return undefined;
    const ratings = await read(
      this.pool,
      ratingRow,
      `SELECT user_id, week, before, online, league FROM rating_weeks
        WHERE user_id = $1 AND (user_id = $3 OR NOT EXISTS (SELECT 1 FROM user_profile p WHERE p.user_id = $1 AND NOT p.public_stats))
        ORDER BY week DESC LIMIT $2`,
      [player.userId, league.RATING_LINE_WEEKS, askedBy]
    );
    return { league: player.league, ratings };
  }

  countGame(game: RatedGame): Promise<Counting> {
    return inTransaction(this.pool, (client) => countIn(client, game));
  }

  async uncountedGames(from: number, to: number): Promise<readonly RatedGame[]> {
    const kept = await read(this.pool, keptGameRow, UNCOUNTED_SQL, [from, to]);
    return kept
      .filter(({ seats }) => seats.every(({ place, hasLeft }) => hasLeft || place !== null))
      .map(({ match_id: matchId, finished_at: endedAt, seats }) => ({ matchId, endedAt, seats: seats.map(({ userId, place, hasLeft }) => ({ userId, place: hasLeft ? null : place })) }));
  }

  async ratingInGame(userId: string, matchId: string): Promise<league.RatingMove | undefined> {
    return (await read(this.pool, moveRow, `SELECT rating_before, rating_after FROM rating_games WHERE match_id = $1 AND user_id = $2`, [matchId, userId]))[0];
  }

  async markOff(from: number, to: number): Promise<void> {
    await this.pool.query(`UPDATE league_weeks SET absent_fall = 0 WHERE state = 'open' AND absent_fall = 1 AND week BETWEEN $1 AND $2`, [league.weekOf(from), league.weekOf(to)]);
  }

  closeWeek(now: number): Promise<Closing> {
    return inTransaction(this.pool, (client) => closeOldest(client, now));
  }

  payPrizes(now: number): Promise<readonly string[]> {
    return inTransaction(this.pool, (client) => paySome(client, now));
  }
}

/** The last closed week that the account had begun: only the closing writes `new_level`. */
async function lastWeekOf(db: Db, userId: string): Promise<EndedWeek | null> {
  const [last] = await read(
    db,
    endedRow,
    `SELECT e.week, e.level, e.new_level, e.days, e.points, e.place,
            (SELECT COUNT(*) FROM league_entries m WHERE m.group_id = e.group_id) AS people,
            (SELECT MAX(o.points) FROM league_entries o WHERE o.user_id = e.user_id AND o.week < e.week) AS best_before,
            (SELECT COUNT(*) FROM league_entries o WHERE o.user_id = e.user_id AND o.new_level = $2) AS top_weeks,
            (SELECT row_to_json(r) FROM rating_weeks r WHERE r.user_id = e.user_id AND r.week = e.week) AS rating
       FROM league_entries e
      WHERE e.user_id = $1 AND e.new_level IS NOT NULL
      ORDER BY e.week DESC LIMIT 1`,
    [userId, league.LEAGUE_LEVELS.length]
  );
  return last ?? null;
}

async function placeOf(db: Db, week: string, userId: string): Promise<Joining | undefined> {
  const [place] = await read(db, placeRow, `SELECT group_id, level FROM league_entries WHERE week = $1 AND user_id = $2`, [week, userId]);
  return place;
}

async function takePlace(client: Db, week: string, userId: string, now: number): Promise<Joining> {
  const bands = await holdWeek(client, week);
  if (bands === undefined) return { status: "counting" };
  const account = await client.query(`SELECT 1 FROM users WHERE id = $1 FOR KEY SHARE`, [userId]);
  if (account.rowCount === 0) return { status: "gone" };
  // The same person may have come in through another server while this one waited for the week.
  const there = await placeOf(client, week, userId);
  if (there !== undefined) return there;
  const level = await levelOf(client, userId, now);
  const groupId = await drawGroup(client, week, bands, league.bandOf(bands, level));
  await client.query(`INSERT INTO league_entries (week, user_id, group_id, level, joined_at) VALUES ($1, $2, $3, $4, $5)`, [week, userId, groupId, level, now]);
  return { status: "in", groupId, level };
}

/** Holds the week, and gives its bands; `undefined` when it can not be entered yet. Later weeks are made by the closing of the one before. */
async function holdWeek(client: Db, week: string): Promise<readonly league.Band[] | undefined> {
  await makeFirstWeek(client, week);
  const [held] = await read(
    client,
    openWeekRow,
    `SELECT bands FROM league_weeks WHERE week = $1 AND state = 'open' FOR UPDATE`,
    [week]
  );
  return held?.bands;
}

/** When there is no week at all. */
async function makeFirstWeek(client: Db, week: string): Promise<void> {
  await client.query(
    `INSERT INTO league_weeks (week, state, bands) SELECT $1, 'open', $2 WHERE NOT EXISTS (SELECT 1 FROM league_weeks) ON CONFLICT (week) DO NOTHING`,
    [week, JSON.stringify(league.bandsOf(league.LEAGUE_LEVELS.map(() => 0)))]
  );
}

/** Where the account stands; who has never played begins on level 1. */
async function levelOf(client: Db, userId: string, now: number): Promise<number> {
  await client.query(`INSERT INTO league_players (user_id, level, best_level, updated_at) VALUES ($1, 1, 1, $2) ON CONFLICT (user_id) DO NOTHING`, [userId, now]);
  const [player] = await read(client, levelRow, `SELECT level FROM league_players WHERE user_id = $1`, [userId]);
  return player!.level;
}

async function drawGroup(client: Db, week: string, bands: readonly league.Band[], band: number): Promise<string> {
  const groups = await read(
    client,
    openGroupRow,
    `SELECT g.id, g.nr, (SELECT COUNT(*) FROM league_entries e WHERE e.group_id = g.id) AS people FROM league_groups g WHERE g.week = $1 AND g.band = $2`,
    [week, band]
  );
  const nr = league.groupFor(bands[band]!, groups, randomInt);
  const there = groups.find((group) => group.nr === nr);
  if (there !== undefined) return there.id;
  const id = randomUUID();
  await client.query(`INSERT INTO league_groups (id, week, band, nr, seed) VALUES ($1, $2, $3, $4, $5)`, [
    id,
    week,
    band,
    nr,
    randomBytes(league.GROUP_SEED_BYTES).toString("hex")
  ]);
  return id;
}

/** In one order, so that two servers do not wait for each other. */
async function expireBefore(db: Db, day: string): Promise<void> {
  await db.query(
    `UPDATE league_runs r SET state = 'expired'
       FROM (SELECT user_id, day FROM league_runs WHERE state = 'playing' AND day < $1 ORDER BY user_id, day FOR UPDATE) late
      WHERE r.user_id = late.user_id AND r.day = late.day`,
    [day]
  );
}

const overWeekRow = z.object({ week: z.string(), bands: bandList, absent_fall: flag });
const standingRow = z
  .object({ user_id: z.string(), level: integer, away: integer, group_id: z.string().nullable() })
  .transform((row) => ({ userId: row.user_id, level: row.level, away: row.away, groupId: row.group_id }));
const playedRow = z
  .object({ user_id: z.string(), level: integer, group_id: z.string(), day: z.string(), points: integer, bots: dayBots.nullable() })
  .transform((row) => ({ userId: row.user_id, groupId: row.group_id, day: row.day, score: dayScore(row.points, row.bots ?? undefined, row.level) }));

type Standing = z.output<typeof standingRow>;
/** A finished game of the week. Without a `score` it waits for its club bot. */
type Played = z.output<typeof playedRow>;
type Counted = Played & { readonly score: number };
const isCounted = (run: Played): run is Counted => run.score !== undefined;

async function closeOldest(client: Db, now: number): Promise<Closing> {
  const [over] = await read(
    client,
    overWeekRow,
    `SELECT week, bands, absent_fall FROM league_weeks WHERE state = 'open' AND week < $1 ORDER BY week LIMIT 1 FOR UPDATE`,
    [league.weekOf(now)]
  );
  if (over === undefined) return { status: "nothing" };
  const { week, bands, absent_fall: wasOn } = over;
  const next = weekAfter(week);
  await client.query(`SELECT 1 FROM users u JOIN league_players p ON p.user_id = u.id ORDER BY u.id FOR KEY SHARE OF u`);
  await expireBefore(client, next);
  const played = await playedIn(client, week);
  const counted = played.filter(isCounted);
  if (counted.length < played.length) return { status: "waits", days: daysOf(played.filter((run) => !isCounted(run))) };

  // On a later day than its own Monday the server was away, and may have been away in the week too. Where nobody has finished a game, perhaps nobody could.
  const playable = wasOn && league.dayOf(now) === next && counted.length > 0;
  const players = playersOf(await standingsIn(client, week), counted);
  const closed = league.closeWeek({ players, playable, bands });
  await writeEntries(client, week, players, closed.entries);
  await writeStandings(client, closed.players, now);
  const people = players.filter(({ entry }) => entry !== null).map(({ userId }) => userId);
  if (playable) await writeRatings(client, ratingsAfter(week, players, await latestRatings(client, people)));
  await client.query(`INSERT INTO league_weeks (week, state, bands) VALUES ($1, 'open', $2) ON CONFLICT (week) DO NOTHING`, [next, JSON.stringify(closed.bands)]);
  await client.query(`UPDATE league_weeks SET state = 'closed', closed_at = $2, absent_fall = $3 WHERE week = $1`, [week, now, Number(playable)]);
  return { status: "closed", week };
}

/** The name of the week after this one, which is that of its Monday. */
function weekAfter(week: string): string {
  return league.dayOf(Date.UTC(Number(week.slice(0, 4)), Number(week.slice(4, 6)) - 1, Number(week.slice(6)) + 7));
}

const playedIn = (client: Db, week: string): Promise<readonly Played[]> =>
  read(
    client,
    playedRow,
    `SELECT e.user_id, e.level, r.group_id, r.day, r.points, d.bots
       FROM league_entries e
       JOIN league_runs r ON r.user_id = e.user_id AND r.group_id = e.group_id AND r.state = 'finished'
       JOIN league_days d ON d.group_id = r.group_id AND d.day = r.day
      WHERE e.week = $1`,
    [week]
  );

const standingsIn = (client: Db, week: string): Promise<readonly Standing[]> =>
  read(client, standingRow, `SELECT p.user_id, p.level, p.away, e.group_id FROM league_players p LEFT JOIN league_entries e ON e.user_id = p.user_id AND e.week = $1`, [week]);

/** The days of these games, each once. */
function daysOf(runs: readonly Played[]): Extract<Closing, { status: "waits" }>["days"] {
  return [...new Map(runs.map(({ groupId, day }) => [`${groupId}/${day}`, { groupId, day }])).values()];
}

function playersOf(standings: readonly Standing[], played: readonly Counted[]): readonly league.LeaguePlayer[] {
  const sums = new Map<string, { readonly days: number; readonly points: number }>();
  for (const { userId, score } of played) {
    const { days, points } = sums.get(userId) ?? { days: 0, points: 0 };
    sums.set(userId, { days: days + 1, points: points + score });
  }
  return standings.map(({ userId, level, away, groupId }) => ({
    userId,
    level,
    away,
    entry: groupId === null ? null : { group: groupId, ...(sums.get(userId) ?? { days: 0, points: 0 }) }
  }));
}

async function latestRatings(client: Db, accounts: readonly string[]): Promise<ReadonlyMap<string, league.RatingWeek>> {
  const latest = await read(
    client,
    ratingRow,
    `SELECT DISTINCT ON (user_id) user_id, week, before, online, league FROM rating_weeks WHERE user_id = ANY($1) ORDER BY user_id, week DESC`,
    [accounts]
  );
  return new Map(latest.map((rating) => [rating.userId, rating]));
}

function ratingsAfter(week: string, players: readonly league.LeaguePlayer[], latest: ReadonlyMap<string, league.RatingWeek>): readonly league.RatingWeek[] {
  const groups = new Map<string, league.RatedMate[]>();
  for (const { userId, entry } of players) {
    if (entry === null) continue;
    const mate = { days: entry.days, points: entry.points, rating: league.ratingInWeek(userId, week, latest.get(userId)) };
    groups.set(entry.group, [...(groups.get(entry.group) ?? []), mate]);
  }
  return [...groups.values()].flatMap((group) => league.ratingAfterWeek(group));
}

async function writeEntries(client: Db, week: string, players: readonly league.LeaguePlayer[], results: readonly league.LeagueResult[]): Promise<void> {
  const entries = new Map(players.map(({ userId, entry }) => [userId, entry]));
  await client.query(
    `UPDATE league_entries e SET days = c.days, points = c.points, place = c.place, new_level = c.new_level, reward = c.reward
       FROM UNNEST($2::text[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[]) AS c (user_id, days, points, place, new_level, reward)
      WHERE e.week = $1 AND e.user_id = c.user_id`,
    [
      week,
      results.map(({ userId }) => userId),
      results.map(({ userId }) => entries.get(userId)!.days),
      results.map(({ userId }) => entries.get(userId)!.points),
      results.map(({ place }) => place),
      results.map(({ newLevel }) => newLevel),
      results.map(({ reward }) => reward)
    ]
  );
}

async function writeStandings(client: Db, players: readonly league.LeagueStanding[], now: number): Promise<void> {
  await client.query(
    `UPDATE league_players p SET level = c.level, best_level = GREATEST(p.best_level, c.level), away = c.away, updated_at = $1
       FROM UNNEST($2::text[], $3::int[], $4::int[]) AS c (user_id, level, away) WHERE p.user_id = c.user_id`,
    [now, players.map(({ userId }) => userId), players.map(({ level }) => level), players.map(({ away }) => away)]
  );
}

/** Whoever writes holds the week, and has read these rows since. */
async function writeRatings(client: Db, ratings: readonly league.RatingWeek[]): Promise<void> {
  await client.query(
    `INSERT INTO rating_weeks (user_id, week, before, online, league) SELECT * FROM UNNEST($1::text[], $2::text[], $3::int[], $4::int[], $5::int[])
     ON CONFLICT (user_id, week) DO UPDATE SET online = EXCLUDED.online, league = EXCLUDED.league`,
    [
      ratings.map(({ userId }) => userId),
      ratings.map(({ week }) => week),
      ratings.map(({ before }) => before),
      ratings.map(({ online }) => online),
      ratings.map((rating) => rating.league)
    ]
  );
}

async function countIn(client: Db, { matchId, endedAt, seats }: RatedGame): Promise<Counting> {
  const ended = league.weekOf(endedAt);
  await makeFirstWeek(client, ended);
  // Also none when this has waited for a closing that has just ended: the game will be told again.
  const [week] = await read(client, weekRow, `SELECT week FROM league_weeks WHERE state = 'open' ORDER BY week LIMIT 1 FOR UPDATE`, []);
  if (week === undefined || week < ended) return "waits";
  const before = await client.query(`SELECT 1 FROM rating_games WHERE match_id = $1 LIMIT 1`, [matchId]);
  if (before.rows.length > 0) return "already";
  const accounts = new Set(await read(client, accountRow, `SELECT id FROM users WHERE id = ANY($1) ORDER BY id FOR KEY SHARE`, [seats.map(({ userId }) => userId)]));
  const latest = await latestRatings(client, [...accounts]);
  const there = seats.filter(({ userId }) => accounts.has(userId)).map(({ userId, place }) => ({ place, rating: league.ratingInWeek(userId, week, latest.get(userId)) }));
  const after = league.ratingAfterGame(there);
  await writeRatings(client, after);
  await client.query(
    `INSERT INTO rating_games (match_id, user_id, week, delta, rating_before, rating_after)
     SELECT $1, g.user_id, $2, g.delta, g.rating_before, g.rating_after FROM UNNEST($3::text[], $4::int[], $5::int[], $6::int[]) AS g (user_id, delta, rating_before, rating_after)`,
    [
      matchId,
      week,
      after.map(({ userId }) => userId),
      after.map(({ online }, nr) => online - there[nr]!.rating.online),
      there.map(({ rating }) => league.ratingOf(rating)),
      after.map((rating) => league.ratingOf(rating))
    ]
  );
  return "counted";
}

/**
 * The results as the recorders of the rooms leave them. Only a match that counts has an outcome (`OutcomeRecorder`), so its rule is
 * not asked again. The seat of a deleted account has no `userId` any more. `$1`, `$2`: from when to when the games ended.
 */
const UNCOUNTED_SQL = `
  SELECT m.match_id, m.finished_at,
         (SELECT COALESCE(json_agg(json_build_object(
                   'userId', s ->> 'userId',
                   'place', r.placement,
                   'hasLeft', EXISTS (SELECT 1 FROM match_events e
                                       WHERE e.match_id = m.match_id AND e.event_json ->> 'type' = 'PLAYER_LEFT' AND e.event_json ->> 'playerId' = s ->> 'corePlayerId')
                 ) ORDER BY s ->> 'seatIndex'), '[]')
            FROM jsonb_array_elements(m.players_json) s
            LEFT JOIN player_game_results r ON r.id = 'mp:' || m.match_id || ':' || (s ->> 'userId')
           WHERE s ? 'userId') AS seats
    FROM matches m
   WHERE m.started_at BETWEEN $1 AND $2 AND m.finished_at <= $2
     AND m.finished_at >= (SELECT EXTRACT(EPOCH FROM TO_DATE(MIN(week), 'YYYYMMDD')) * 1000 FROM league_weeks)
     AND EXISTS (SELECT 1 FROM match_user_outcomes o WHERE o.match_id = m.match_id)
     AND NOT EXISTS (SELECT 1 FROM rating_games g WHERE g.match_id = m.match_id)
   ORDER BY m.finished_at, m.match_id`;

/** So many prizes are laid ready in one transaction. */
const PRIZES_AT_ONCE = 100;
const prizeRow = z.object({ week: z.string(), user_id: z.string(), level: integer, days: integer, reward: integer });

/** The accounts are held first, in their order, as everywhere. Another server at the same prizes waits at the first parcel, and then finds all of them laid. */
async function paySome(client: Db, now: number): Promise<readonly string[]> {
  const prizes = await read(
    client,
    prizeRow,
    `SELECT e.week, e.user_id, e.level, e.days, e.reward FROM league_entries e JOIN users u ON u.id = e.user_id
      WHERE e.reward > 0 AND e.paid_at IS NULL ORDER BY e.user_id, e.week LIMIT $1 FOR KEY SHARE OF u`,
    [PRIZES_AT_ONCE]
  );
  if (prizes.length === 0) return [];
  for (const { week, user_id: userId, level, days, reward: coins } of prizes) {
    await runScript(client, layCoins({ userId, ref: `league:${week}`, coins, reason: "league_reward", why: { of: "leagueWeek", week, level, days } }, now));
  }
  await client.query(`UPDATE league_entries e SET paid_at = $1 FROM UNNEST($2::text[], $3::text[]) AS p (week, user_id) WHERE e.week = p.week AND e.user_id = p.user_id`, [
    now,
    prizes.map(({ week }) => week),
    prizes.map(({ user_id: userId }) => userId)
  ]);
  return prizes.map(({ user_id: userId }) => userId);
}

/** A script in the caller's transaction. One that moves coins is for the storage, which keeps the purses. */
async function runScript<T>(client: Db, script: Script<T>): Promise<T> {
  let step = script.next();
  while (!step.done) {
    if (!("sql" in step.value)) throw new Error("The league moves no coins by itself.");
    step = script.next((await client.query(statementSql(step.value, "$"), step.value.values)).rows);
  }
  return step.value;
}
