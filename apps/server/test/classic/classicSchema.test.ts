import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

/**
 * Migrations 0020, 0021 and 0035 in both dialects, through the real migration runners. Each
 * test writes a legal row first and then its illegal twin, so a typo in the
 * test's SQL cannot make the illegal row fail for the wrong reason.
 */
interface Db {
  run(sql: string): Promise<void>;
  close(): Promise<void>;
}

async function openSqlite(): Promise<Db> {
  const file = join(tmpdir(), `classic-schema-${process.pid}-${Date.now()}-${Math.random()}.sqlite`);
  await new SqliteStorage({ filename: file }).close();
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  return {
    run: async (sql) => db.exec(sql),
    close: async () => {
      db.close();
      for (const suffix of ["", "-wal", "-shm"]) {
        rmSync(`${file}${suffix}`, { force: true });
      }
    }
  };
}

async function openPostgres(): Promise<Db> {
  const schema = await createTestSchema("classic_schema");
  await (await PostgresStorage.open(schema.url)).close();
  return {
    run: async (sql) => {
      await schema.sql.query(sql);
    },
    close: () => schema.drop()
  };
}

const dialects: readonly (readonly [string, () => Promise<Db>])[] = [
  ["SQLite", openSqlite],
  ...(postgresUrl ? ([["PostgreSQL", openPostgres]] as const) : [])
];

const USER = `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
  VALUES ('u1', 'u1', 'u1', 'x', 'avatar-01', 1, 1)`;

function match(id: string, more: Record<string, string> = {}): string {
  const row: Record<string, string> = { id: `'${id}'`, room_id: "'r'", seed: "'s'", target: "100", fee: "50", pot: "200", started_at: "1", ...more };
  return `INSERT INTO classic_matches (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
}

function hold(entryId: string, more: Record<string, string> = {}): string {
  const row: Record<string, string> = {
    entry_id: `'${entryId}'`,
    user_id: "'u1'",
    room_id: "'r'",
    seat: "0",
    fee: "50",
    state: "'held'",
    created_at: "1",
    updated_at: "1",
    ...more
  };
  return `INSERT INTO classic_entry_holds (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
}

describe.each(dialects)("migration 0020 Classic Domino (%s)", (_name, open) => {
  let db: Db;

  beforeEach(async () => {
    db = await open();
    await db.run(USER);
  });

  afterEach(async () => {
    await db.close();
  });

  it("holds a fee in one of six states, at one of four seats, for an account that exists", async () => {
    await db.run(match("r:m1"));
    for (const [n, state] of ["pending", "held", "refunded"].entries()) {
      await db.run(hold(`r:e${n}:s0`, { state: `'${state}'` }));
    }
    for (const [n, state] of ["banked", "forfeited", "paid"].entries()) {
      await db.run(hold(`r:e${n + 3}:s1`, { state: `'${state}'`, match_id: "'r:m1'", seat: "1" }));
    }
    await expect(db.run(hold("r:e9:s0", { state: "'lost'" }))).rejects.toThrow();
    await expect(db.run(hold("r:e9:s0", { seat: "4" }))).rejects.toThrow();
    await expect(db.run(hold("r:e9:s0", { fee: "0" }))).rejects.toThrow();
    await expect(db.run(hold("r:e9:s0", { user_id: "'nobody'" }))).rejects.toThrow();
    await expect(db.run(hold("r:e0:s0"))).rejects.toThrow();
  });

  it("a fee that went into a match names the match", async () => {
    await db.run(match("r:m1"));
    for (const state of ["banked", "forfeited", "paid"]) {
      await expect(db.run(hold(`r:x-${state}`, { state: `'${state}'` }))).rejects.toThrow();
      await expect(db.run(hold(`r:y-${state}`, { state: `'${state}'`, match_id: "'r:m2'" }))).rejects.toThrow();
    }
  });

  it("a match burns no more than its pot and ended normally only if it ended", async () => {
    await db.run(match("r:m1", { burned: "200" }));
    await db.run(match("r:m2", { ended_at: "5", ended_normally: "1" }));
    await expect(db.run(match("r:m3", { burned: "201" }))).rejects.toThrow();
    await expect(db.run(match("r:m4", { burned: "-1" }))).rejects.toThrow();
    await expect(db.run(match("r:m5", { ended_normally: "1" }))).rejects.toThrow();
    await expect(db.run(match("r:m6", { ended_normally: "2", ended_at: "5" }))).rejects.toThrow();
    await expect(db.run(match("r:m7", { fee: "-1" }))).rejects.toThrow();
  });
});

function result(matchId: string, seat: number, more: Record<string, string> = {}): string {
  const row: Record<string, string> = {
    match_id: `'${matchId}'`,
    seat: String(seat),
    player: "'human'",
    user_id: "'u1'",
    place: String(seat + 1),
    points: "10",
    rounds_won: "1",
    outcome: "'finished'",
    payout: "0",
    ...more
  };
  return `INSERT INTO classic_results (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
}

type StatsTable = "classic_user_stats" | "fives_user_stats";

function stats(table: StatsTable, more: Record<string, string> = {}): string {
  const row: Record<string, string> = { user_id: "'u1'", games: "3", place1: "1", place2: "1", place3: "0", place4: "0", left_games: "1", updated_at: "1", ...more };
  return `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).join(", ")})`;
}

describe.each(dialects)("migration 0021 Classic results and statistics (%s)", (_name, open) => {
  let db: Db;

  beforeEach(async () => {
    db = await open();
    await db.run(USER);
    await db.run(match("r:m1", { ended_at: "5", ended_normally: "1" }));
  });

  afterEach(async () => {
    await db.close();
  });

  it("a seat of a match that exists, once, at one place; only a person's seat has an account and a prize, and a bot sat to the end", async () => {
    await db.run(result("r:m1", 0, { payout: "140" }));
    await db.run(result("r:m1", 1, { player: "'guest'", user_id: "NULL", outcome: "'left'" }));
    await db.run(result("r:m1", 2, { player: "'bot'", user_id: "NULL" }));
    await db.run(result("r:m1", 3, { outcome: "'absent'" }));
    await expect(db.run(result("r:m1", 0, { place: "2" }))).rejects.toThrow();
    await expect(db.run(result("r:m2", 0))).rejects.toThrow();
    await db.run(match("r:m3", { ended_at: "5", ended_normally: "1" }));
    await db.run(result("r:m3", 0));
    await expect(db.run(result("r:m3", 1, { place: "1" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { seat: "4" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { place: "5" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { player: "'alien'" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { outcome: "'won'" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { player: "'bot'" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { player: "'guest'", user_id: "NULL", payout: "5" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { player: "'bot'", user_id: "NULL", outcome: "'left'" }))).rejects.toThrow();
    await expect(db.run(result("r:m3", 1, { points: "-1" }))).rejects.toThrow();
  });

  it.each<StatsTable>(["classic_user_stats", "fives_user_stats"])("an account's statistics (%s) add up: every game has a place or was left, and the rated ones are a part of them; they go with the account", async (table) => {
    await db.run(stats(table, { rated_games: "2", rated_wins: "1", last_rated_win_at: "9" }));
    await db.run(`DELETE FROM ${table}`);
    await expect(db.run(stats(table, { games: "4" }))).rejects.toThrow();
    await expect(db.run(stats(table, { rated_games: "4" }))).rejects.toThrow();
    await expect(db.run(stats(table, { rated_games: "2", rated_wins: "2", last_rated_win_at: "9" }))).rejects.toThrow();
    await expect(db.run(stats(table, { rated_games: "1", rated_wins: "1" }))).rejects.toThrow();
    await expect(db.run(stats(table, { last_rated_win_at: "9" }))).rejects.toThrow();
    await expect(db.run(stats(table, { user_id: "'nobody'" }))).rejects.toThrow();
    await db.run(stats(table));
    await db.run(`DELETE FROM users WHERE id = 'u1'`);
    await db.run(USER);
    await db.run(stats(table));
  });
});
