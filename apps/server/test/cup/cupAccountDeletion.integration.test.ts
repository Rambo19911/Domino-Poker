import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Client } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { AdminPlayerGovernanceService } from "../../src/admin/AdminPlayerGovernanceService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, PlayWorld, START } from "./playWorld.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * An account deleted while it has an entry in a Weekly Cup. Before the start
 * the entry goes with the account, and its fee with its wallet. From the start
 * until the cup's money is settled the account is not deleted: a seat in play,
 * a fee in the pool and a finalist's prize all need it. After that, it goes.
 */

describeIfPostgres("Weekly Cup: deleting an account that has an entry (real PostgreSQL)", () => {
  let world: PlayWorld;

  afterEach(async () => {
    await world.close();
  });

  /** The admin's way to delete an account, with an audit that only counts. */
  function governance(): { readonly service: AdminPlayerGovernanceService; readonly audited: () => number } {
    let audited = 0;
    const audit = { record: async () => void (audited += 1) } as unknown as AdminAuditService;
    return { service: new AdminPlayerGovernanceService(world.storage, world.wallet, audit, world.clock.now), audited: () => audited };
  }

  const rowsOf = async (userId: string): Promise<unknown> => ({
    entries: await world.rows(`SELECT state FROM cup_entries WHERE user_id = $1`, [userId]),
    seats: await world.rows(`SELECT stage_idx, table_no, seat FROM cup_seats WHERE user_id = $1`, [userId]),
    ledger: await world.rows(`SELECT reason, delta::float8 AS delta FROM coin_ledger WHERE user_id = $1 AND reason LIKE 'cup_%' ORDER BY ref, reason`, [userId])
  });

  it("before the start the entry goes with its account: the cup starts without it, and holds one fee less", async () => {
    world = await PlayWorld.open();
    const ids = await world.addAccounts(10);
    await world.toTheStart(ids);
    const { service, audited } = governance();

    expect(await service.deletePlayer(ids[3]!, {})).toBe("deleted");
    expect(audited()).toBe(1);
    expect(await rowsOf(ids[3]!)).toEqual({ entries: [], seats: [], ledger: [] });
    expect(await world.feesHeld()).toBe(9 * FEE);

    await world.advanceTo(START);
    expect(await world.cup()).toMatchObject({ state: "running", field_size: 9 });
    expect(world.wakeFailures).toEqual([]);
  });

  it("from the start until the money is settled the account stays, and nothing of it is touched; once the cup is paid it goes", async () => {
    world = await PlayWorld.open();
    const finalists = await world.finishedCup(9, 2);
    const seated = (await world.seats(0)).find((row) => row.user_id !== null && !finalists.includes(row.user_id))!.user_id!;
    const { service, audited } = governance();
    // A finished cup whose prizes are not paid yet, as it is between the end of the final and the payout.
    await world.stopCup();

    for (const userId of [seated, finalists[0]!]) {
      const before = await rowsOf(userId);
      expect(await world.storage.accountInCup(userId)).toBe(true);
      expect(await service.deletePlayer(userId, {})).toBe("in_cup");
      expect(await world.storage.hardDeleteUser(userId)).toBe("in_cup");
      expect(await world.storage.getUserById(userId)).toBeDefined();
      expect(await rowsOf(userId)).toEqual(before);
    }
    expect(audited()).toBe(0);

    await world.restart();
    await world.settle();
    expect(await world.cup()).toMatchObject({ state: "paid" });
    expect(await world.storage.accountInCup(finalists[0]!)).toBe(false);
    expect(await service.deletePlayer(finalists[0]!, {})).toBe("deleted");
    expect(await world.cup()).toMatchObject({ state: "paid" });
    expect(await rowsOf(finalists[0]!)).toEqual({ entries: [], seats: [], ledger: [] });
  });

  it("a cancelled cup keeps its accounts until every fee is back", async () => {
    world = await PlayWorld.open();
    const { present } = await world.cancelledCup(8, 2);
    await world.stopCup();
    expect(await world.cup()).toMatchObject({ state: "cancelled" });
    expect(await world.storage.hardDeleteUser(present[0]!)).toBe("in_cup");

    await world.restart();
    await world.settle();
    expect(await world.cup()).toMatchObject({ state: "refunded" });
    expect(await world.storage.hardDeleteUser(present[0]!)).toBe("deleted");
  });

  it("a cup that starts while the account is being deleted: the deletion waits for the start, sees it, and deletes nothing", async () => {
    world = await PlayWorld.open();
    const { present } = await world.seedEntries(9);
    await world.stopCup();
    const starter = new Client({ connectionString: world.schema.url });
    await starter.connect();
    try {
      await starter.query("BEGIN");
      await starter.query(`UPDATE cups SET state = 'running', stage_idx = 0, rev = rev + 1 WHERE id = $1`, [CUP_ID]);
      const deleting = world.storage.hardDeleteUser(present[0]!);
      // The deletion is held by the start's lock on the cup.
      const early = await Promise.race([deleting, new Promise((resolve) => setTimeout(() => resolve("waiting"), 300))]);
      expect(early).toBe("waiting");
      await starter.query("COMMIT");
      expect(await deleting).toBe("in_cup");
      expect(await world.storage.getUserById(present[0]!)).toBeDefined();
    } finally {
      await starter.end();
    }
  });
});

describe("Weekly Cup: deleting an account that has an entry (SQLite, one writer)", () => {
  it("is refused while its cup has started and is not settled, and done before the start and after it", async () => {
    const file = join(tmpdir(), `cup-delete-${process.pid}-${Date.now()}.sqlite`);
    const storage = new SqliteStorage({ filename: file });
    const db = new DatabaseSync(file);
    try {
      for (const id of ["u1", "u2", "u3"]) {
        await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      }
      db.exec(`INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit)
               VALUES ('c1', 'poker', '2026-12-19T10:00', 'Europe/Riga', 1, 'check_in', 20000, 0, 'aa', 'bb')`);
      db.exec(`INSERT INTO cup_entries (cup_id, user_id, attempt, state) VALUES ('c1', 'u1', 1, 'checked_in'), ('c1', 'u2', 1, 'checked_in')`);

      expect(await storage.accountInCup("u1")).toBe(false);
      expect(await storage.hardDeleteUser("u1")).toBe("deleted");

      for (const state of ["running", "finished", "cancelled"]) {
        db.exec(`UPDATE cups SET state = '${state}', stage_idx = ${state === "running" ? 0 : "NULL"}, cancel_reason = ${state === "cancelled" ? "'server_down'" : "NULL"}`);
        expect(await storage.accountInCup("u2")).toBe(true);
        expect(await storage.hardDeleteUser("u2")).toBe("in_cup");
      }
      db.exec(`UPDATE cups SET state = 'refunded'`);
      expect(await storage.hardDeleteUser("u2")).toBe("deleted");
      expect(await storage.hardDeleteUser("u3")).toBe("deleted");
      expect(await storage.hardDeleteUser("u3")).toBe("not_found");
    } finally {
      db.close();
      await storage.close();
      for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
    }
  });
});
