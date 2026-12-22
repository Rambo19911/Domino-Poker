import { parsePublicKey } from "@domino-poker/shared";
import { Pool } from "pg";
import { afterEach, beforeEach, expect, it } from "vitest";

import { MIGRATIONS, runMigrations, type MigratablePool, type Migration } from "../../src/storage/migrations.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "../cup/pgSchema.js";

/** What a process that dies or fails half way, or two processes that start at once, leave behind. */
describeIfPostgres("runMigrations on PostgreSQL", () => {
  let schema: TestSchema;
  const pools: Pool[] = [];

  const pool = (): Pool => {
    const opened = new Pool({ connectionString: schema.url, max: 2 });
    pools.push(opened);
    return opened;
  };
  const tables = async (): Promise<string[]> => {
    const found = await schema.sql.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1`
    );
    return found.rows.map((row) => row.name);
  };
  const recorded = async (): Promise<string[]> =>
    (await schema.sql.query<{ id: string }>(`SELECT id FROM schema_migrations ORDER BY id`)).rows.map((row) => row.id);

  beforeEach(async () => {
    schema = await createTestSchema("migrations");
  });

  afterEach(async () => {
    await Promise.all(pools.splice(0).map((one) => one.end()));
    await schema.drop();
  });

  const good: Migration = { id: "0001_good", up: "CREATE TABLE good (id TEXT)" };
  const broken: Migration = { id: "0002_broken", up: "CREATE TABLE half (id TEXT); INSERT INTO half VALUES ('x'); SELECT 1 / 0;" };
  const mended: Migration = { id: "0002_broken", up: "CREATE TABLE half (id TEXT)" };

  it("a migration that fails half way leaves nothing behind, and the next start can run it again", async () => {
    await expect(runMigrations(pool(), { migrations: [good, broken] })).rejects.toThrow("division by zero");

    expect(await tables()).toEqual(["good", "schema_migrations"]);
    expect(await recorded()).toEqual(["0001_good"]);

    expect(await runMigrations(pool(), { migrations: [good, mended] })).toEqual(["0002_broken"]);
    expect(await recorded()).toEqual(["0001_good", "0002_broken"]);
  });

  it("a process that dies between a migration and its mark leaves neither", async () => {
    const real = pool();
    const dies = async (text: string, run: () => Promise<unknown>): Promise<never> => {
      if (text.includes("INSERT INTO schema_migrations")) throw new Error("the process died");
      return (await run()) as never;
    };
    const dying: MigratablePool = {
      connect: async () => {
        const client = await real.connect();
        return { query: (text, values) => dies(text, () => client.query(text, values as unknown[])), release: (error) => client.release(error) };
      }
    };

    await expect(runMigrations(dying, { migrations: [good] })).rejects.toThrow("the process died");

    expect(await tables()).toEqual(["schema_migrations"]);
    expect(await runMigrations(pool(), { migrations: [good] })).toEqual(["0001_good"]);
  });

  it("two processes that start at once run each migration once", async () => {
    // Neither statement can run twice, and the first process is still in the middle when the second one looks.
    const slow: Migration = { id: "0001_slow", up: "CREATE TABLE slow (id TEXT); SELECT pg_sleep(0.3);" };

    const ran = await Promise.all([pool(), pool(), pool()].map((one) => runMigrations(one, { migrations: [slow, good] })));

    expect(ran.flat().sort()).toEqual(["0001_good", "0001_slow"]);
    expect(await recorded()).toEqual(["0001_good", "0001_slow"]);
  });

  it("0026 gives every account there was its own public key; run again it changes none, and an account made without one is let in", async () => {
    const before = MIGRATIONS.filter((migration) => migration.id < "0026_public_key");
    const migrations = MIGRATIONS.filter((migration) => migration.id <= "0026_public_key");
    const keys = async (): Promise<unknown[]> => (await schema.sql.query<{ public_key: unknown }>("SELECT public_key FROM users ORDER BY id")).rows.map((row) => row.public_key);
    const add = (from: number, to: number) =>
      schema.sql.query(
        `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
         SELECT 'u' || n, 'u' || n, 'u' || n, 'h', 'avatar-01', 1, 1 FROM generate_series(${from}::int, ${to}::int) n`
      );
    await runMigrations(pool(), { migrations: before });
    await add(1, 50);

    expect(await runMigrations(pool(), { migrations })).toEqual(["0026_public_key"]);
    const given = await keys();
    expect(given.filter((key) => parsePublicKey(key) !== null)).toHaveLength(50);
    expect(new Set(given).size).toBe(50);

    expect(await runMigrations(pool(), { migrations })).toEqual([]);
    await schema.sql.query(MIGRATIONS.find((migration) => migration.id === "0026_public_key")!.up);
    expect(await keys()).toEqual(given);

    await add(51, 52);
    expect((await keys()).filter((key) => key === null)).toHaveLength(2);
  });
});
