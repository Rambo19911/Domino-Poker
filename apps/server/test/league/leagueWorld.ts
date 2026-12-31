import { league } from "@domino-poker/shared";
import { Pool } from "pg";

import type { DayBots, LeagueRun, LeagueStore } from "../../src/league/LeagueStore.js";
import { PostgresLeagueStore } from "../../src/league/PostgresLeagueStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { createTestSchema, type TestSchema } from "../cup/pgSchema.js";

const DAY_MS = 86_400_000;
/** A Monday, 00:00 UTC. */
export const MONDAY = Date.UTC(2027, 0, 11);
export const WEEK = "20270111";
/** Some moment of a day of the first week, 0 for its Monday; 7 is the Monday after it. */
export const on = (day: number): number => MONDAY + day * DAY_MS + 3_600_000;
/** To the hour, by the same days. */
export const momentOf = (day: number, hour: number): number => MONDAY + (day * 24 + hour) * 3_600_000;
export const dayName = (day: number): string => league.dayOf(on(day));

export type Row = Readonly<Record<string, unknown>>;

/** A database of the league with two servers on it. */
export class LeagueWorld {
  private constructor(
    private readonly schema: TestSchema,
    readonly storage: PostgresStorage,
    readonly stores: readonly [PostgresLeagueStore, PostgresLeagueStore]
  ) {}

  static async open(): Promise<LeagueWorld> {
    const schema = await createTestSchema("league");
    return new LeagueWorld(schema, await PostgresStorage.open(schema.url), [PostgresLeagueStore.open(schema.url), PostgresLeagueStore.open(schema.url)]);
  }

  get url(): string {
    return this.schema.url;
  }

  async close(): Promise<void> {
    await Promise.all([this.storage.close(), ...this.stores.map((store) => store.close())]);
    await this.schema.drop();
  }

  async clear(): Promise<void> {
    await this.rows("TRUNCATE users, league_weeks CASCADE");
  }

  async rows(sql: string, values: readonly unknown[] = []): Promise<readonly Row[]> {
    return (await this.schema.sql.query(sql, [...values])).rows;
  }

  async accounts(ids: readonly string[]): Promise<void> {
    await this.rows(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at, public_key)
       SELECT id, 'Name of ' || id, id, 'x', 'avatar-01', 1, 1, md5(id) FROM UNNEST($1::text[]) AS id`,
      [ids]
    );
  }

  /** Accounts that have played before and stand on these levels now. */
  async players(levels: Readonly<Record<string, number>>, away = 0): Promise<void> {
    await this.accounts(Object.keys(levels));
    await this.rows(
      `INSERT INTO league_players (user_id, level, best_level, away, updated_at) SELECT id, level, level, $3, 1 FROM UNNEST($1::text[], $2::int[]) AS p (id, level)`,
      [Object.keys(levels), Object.values(levels), away]
    );
  }

  async placeOf(userId: string, now: number, store: LeagueStore = this.stores[0]): Promise<{ readonly groupId: string; readonly level: number }> {
    const joining = await store.join(userId, now);
    if (joining.status !== "in") throw new Error(`${userId} is not in: ${joining.status}`);
    return joining;
  }

  /** The account opens its game of the day. */
  async start(userId: string, day: number, store: LeagueStore = this.stores[0]): Promise<LeagueRun> {
    const { groupId } = await this.placeOf(userId, on(day), store);
    await store.openDay(groupId, dayName(day));
    return store.openRun({ userId, day: dayName(day), groupId, lightning: false, eye: false, startedAt: on(day) });
  }

  /** The account plays its game of the day to the end. */
  async play(userId: string, day: number, points: number, store: LeagueStore = this.stores[0]): Promise<void> {
    const { rev } = await this.start(userId, day, store);
    const isSaved = await store.saveRun({ userId, day: dayName(day), rev, actions: ["b0"], hints: [], end: { points, at: on(day) + 1 } });
    if (!isSaved) throw new Error(`the game of ${userId} was not saved`);
  }

  /** The bots have played every day there is. */
  async botsPlay(results: DayBots): Promise<void> {
    for (const { group_id: groupId, day } of await this.rows("SELECT group_id, day FROM league_days")) await this.stores[0].saveBots(String(groupId), String(day), results);
  }

  /** All that a closing writes. */
  async books(): Promise<unknown> {
    return {
      weeks: await this.rows("SELECT week, state, bands, absent_fall, closed_at FROM league_weeks ORDER BY week"),
      entries: await this.rows("SELECT week, user_id, days, points, place, new_level, reward, paid_at FROM league_entries ORDER BY week, user_id"),
      players: await this.rows("SELECT * FROM league_players ORDER BY user_id"),
      ratings: await this.rows("SELECT * FROM rating_weeks ORDER BY user_id, week"),
      runs: await this.rows("SELECT * FROM league_runs ORDER BY user_id, day")
    };
  }
}

/** A pool that remembers every row the database has given out. */
export function overheard(url: string): { readonly pool: Pool; readonly rows: unknown[] } {
  const pool = new Pool({ connectionString: url, max: 2 });
  const rows: unknown[] = [];
  const ask = pool.query.bind(pool) as (sql: string, values?: unknown[]) => Promise<{ readonly rows: unknown[] }>;
  const query = async (sql: string, values?: unknown[]): Promise<unknown> => {
    const answer = await ask(sql, values);
    rows.push(...answer.rows);
    return answer;
  };
  return { pool: Object.assign(pool, { query }) as Pool, rows };
}
