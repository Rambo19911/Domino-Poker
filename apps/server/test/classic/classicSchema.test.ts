import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

/**
 * Migration 0020 in both dialects, through the real migration runners. Each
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
