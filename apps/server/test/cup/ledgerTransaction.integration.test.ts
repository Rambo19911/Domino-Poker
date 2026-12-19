import { Client } from "pg";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { createTestSchema, describeIfPostgres, type TestSchema } from "./pgSchema.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * The question the cup's money design starts from: can the existing
 * `applyLedger` take part in a caller's transaction? It cannot. It takes no
 * connection, opens its own from the pool and commits there. So "fee and entry
 * row in one transaction" is not available without changing the ledger, and the
 * cup takes the fee first and keeps the ledger as the truth.
 */
describeIfPostgres("applyLedger and a caller's transaction (real PostgreSQL)", () => {
  let schema: TestSchema;
  let storage: PostgresStorage;
  let caller: Client;

  beforeEach(async () => {
    schema = await createTestSchema("cup_ledger_tx");
    storage = await PostgresStorage.open(schema.url);
    await schema.sql.query(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
       VALUES ('u1', 'u1', 'u1', 'x', 'avatar-01', 1, 1)`
    );
    caller = new Client({ connectionString: schema.url });
    await caller.connect();
  });

  afterEach(async () => {
    await caller.end();
    await storage.close();
    await schema.drop();
  });

  it("commits on its own: rolling back the caller's transaction keeps the ledger row and loses the caller's row", async () => {
    await caller.query("BEGIN");
    await caller.query(
      `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee)
       VALUES ('cup-x', 'poker', '2026-12-19T10:00', 'Europe/Riga', 1, 'registration', 100, 0)`
    );

    const result = await storage.applyLedger({
      id: "led-1",
      userId: "u1",
      delta: 500,
      reason: "cup_refund",
      ref: "cup-x:1",
      now: 5
    });
    expect(result).toEqual({ ok: true, applied: true, balance: 500 });

    // The ledger row is already visible to everyone else, before the caller decides anything.
    const seenBeforeRollback = await schema.sql.query(`SELECT delta FROM coin_ledger WHERE user_id = 'u1'`);
    expect(seenBeforeRollback.rows).toEqual([{ delta: 500 }]);

    await caller.query("ROLLBACK");

    const ledger = await schema.sql.query(`SELECT reason, ref, delta FROM coin_ledger WHERE user_id = 'u1'`);
    expect(ledger.rows).toEqual([{ reason: "cup_refund", ref: "cup-x:1", delta: 500 }]);
    expect(await storage.getBalance("u1")).toBe(500);
    const cups = await schema.sql.query(`SELECT id FROM cups`);
    expect(cups.rows).toEqual([]);
  });
});
