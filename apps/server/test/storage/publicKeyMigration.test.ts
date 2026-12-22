import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { parsePublicKey } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it } from "vitest";

import { buildMigrations } from "../../src/storage/schema.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";

const ID = "0026_public_key";

/** A SQLite file as the release before left it, opened by this one. The same on PostgreSQL: `migrations.integration.test.ts`. */
let folder: string;
let filename: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "public-key-"));
  filename = join(folder, "game.sqlite");
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

function onFile<T>(run: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(filename);
  try {
    return run(db);
  } finally {
    db.close();
  }
}

function databaseOfTheReleaseBefore(accounts: number): void {
  onFile((db) => {
    db.exec("CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
    for (const { id, up } of buildMigrations("sqlite").filter((migration) => migration.id < ID)) {
      db.exec(up);
      db.prepare("INSERT INTO schema_migrations VALUES (?, 1)").run(id);
    }
    const add = db.prepare("INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES (?, ?, ?, 'h', 'avatar-01', 1, 1)");
    db.exec("BEGIN");
    for (let n = 0; n < accounts; n += 1) add.run(`u${n}`, `u${n}`, `u${n}`);
    db.exec("COMMIT");
  });
}

const keys = (): unknown[] => onFile((db) => db.prepare("SELECT public_key FROM users ORDER BY id").all().map((row) => row.public_key));
const start = (): Promise<void> => new SqliteStorage({ filename }).close();

it("gives every account there was its own key, and the next start changes none", async () => {
  databaseOfTheReleaseBefore(50);

  await start();
  const given = keys();
  expect(given.filter((key) => parsePublicKey(key) !== null)).toHaveLength(50);
  expect(new Set(given).size).toBe(50);

  await start();
  expect(keys()).toEqual(given);
});

it("runs again after a process that died before its end: nothing of the first run is left", async () => {
  databaseOfTheReleaseBefore(2);
  onFile((db) => {
    db.exec("BEGIN IMMEDIATE");
    db.exec(buildMigrations("sqlite").find((migration) => migration.id === ID)!.up);
    // Closed without a COMMIT, as a process that dies leaves it.
  });

  await start();
  expect(new Set(keys()).size).toBe(2);
});
