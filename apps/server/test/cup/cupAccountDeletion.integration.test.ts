import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { cup } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminAuditService } from "../../src/admin/AdminAuditService.js";
import { AdminPlayerGovernanceService } from "../../src/admin/AdminPlayerGovernanceService.js";
import { donationRef } from "../../src/cup/cupLedger.js";
import { CupService } from "../../src/cup/CupService.js";
import type { CupStore } from "../../src/cup/CupStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, PlayWorld, START } from "./playWorld.js";
import { beforeFirst } from "./world.js";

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

describeIfPostgres("Weekly Cup: deleting an account that has given to a cup (real PostgreSQL)", () => {
  const GIFT = cup.donationAmount(50_000);
  let world: PlayWorld;
  let audited: number;
  let service: AdminPlayerGovernanceService;

  beforeEach(async () => {
    world = await PlayWorld.open();
    audited = 0;
    service = new AdminPlayerGovernanceService(world.storage, world.wallet, { record: async () => void (audited += 1) } as unknown as AdminAuditService, world.clock.now);
  });

  afterEach(async () => {
    await world.close();
  });

  async function giver(id: string, coins = 60_000): Promise<string> {
    const [userId] = await world.addAccounts(1, id, coins);
    return userId!;
  }
  const give = (userId: string, donationId = "gift") => world.service.donate({ userId, donationId, cupId: CUP_ID, amount: GIFT });
  const donations = (): Promise<unknown[]> => world.rows(`SELECT user_id, display_name, amount, state FROM cup_donations ORDER BY user_id, id`);
  const heldByCup = async (): Promise<number> => Number((await world.rows<{ held: string }>(`SELECT COALESCE(-SUM(delta), 0) AS held FROM coin_ledger WHERE reason LIKE 'cup_donation%'`))[0]!.held);

  async function expectKept(userId: string): Promise<void> {
    const before = [await donations(), await world.balances([userId]), await heldByCup()];
    expect(await world.storage.accountInCup(userId)).toBe(true);
    expect(await service.deletePlayer(userId, {})).toBe("in_cup");
    expect(await world.storage.hardDeleteUser(userId)).toBe("in_cup");
    expect(audited).toBe(0);
    expect(await world.storage.getUserById(userId)).toBeDefined();
    expect([await donations(), await world.balances([userId]), await heldByCup()]).toEqual(before);
  }

  it("is refused from the donation until the cup is paid; then the account goes, its name with it, and the fund and the prizes stay", async () => {
    const userId = await giver("g");
    expect(await give(userId)).toEqual({ ok: true });
    await expectKept(userId);
    const states: string[] = [];
    for (const state of ["check_in", "running", "finished"]) {
      await world.rows(`UPDATE cups SET state = $2, seed = 'aa', seed_commit = 'bb', stage_idx = CASE WHEN $2 = 'running' THEN 0 END WHERE id = $1`, [CUP_ID, state]);
      await expectKept(userId);
      states.push(state);
    }
    expect(states).toHaveLength(3);
    await world.rows(`UPDATE cups SET state = 'registration', seed = NULL, seed_commit = NULL, stage_idx = NULL WHERE id = $1`, [CUP_ID]);

    await world.finishedCup(9, 2);
    await world.settle();
    await world.restart();
    expect(await world.cup()).toMatchObject({ state: "paid" });
    const before = (await world.service.current()).last;
    expect(before).toMatchObject({ state: "paid", prizePool: cup.prizePool({ entries: 11, donated: GIFT }) });

    expect(await service.deletePlayer(userId, {})).toBe("deleted");
    expect(await donations()).toEqual([{ user_id: userId, display_name: "Former player", amount: GIFT, state: "confirmed" }]);
    expect((await world.service.current()).last).toEqual(before);
    expect((await world.admin.overview()).cups.find((row) => row.id === CUP_ID)).toMatchObject({ prizePool: cup.prizePool({ entries: 11, donated: GIFT }) });
  });

  it("is refused while a cancelled cup holds the donation, also one another release closed; once the coins are back the account goes", async () => {
    const userId = await giver("g");
    await give(userId);
    await world.stopCup();
    for (const state of ["cancelled", "refunded"]) {
      await world.rows(`UPDATE cups SET state = $2, cancel_reason = 'admin', rev = rev + 1 WHERE id = $1`, [CUP_ID, state]);
      await expectKept(userId);
    }

    await world.restart();

    expect(await world.balances([userId])).toEqual([60_000]);
    expect(await service.deletePlayer(userId, {})).toBe("deleted");
    expect(await donations()).toEqual([{ user_id: userId, display_name: "Former player", amount: GIFT, state: "refunded" }]);
  });

  it("is refused for a donation whose coins are taken and that is not in the fund yet; one that never took a coin holds nobody", async () => {
    const [taken, asked] = [await giver("t"), await giver("a")];
    await world.stopCup();
    for (const userId of [taken, asked]) await world.rows(`INSERT INTO cup_donations VALUES ($1, 'gift', $2, 'Some Name', 50000, 'pending', 1)`, [userId, CUP_ID]);
    await world.wallet.debitCupDonation(taken, donationRef(CUP_ID, "gift"), GIFT);

    await expectKept(taken);
    expect(await service.deletePlayer(asked, {})).toBe("deleted");
    expect(await donations()).toContainEqual({ user_id: asked, display_name: "Former player", amount: GIFT, state: "pending" });
  });

  it("coins that are being taken while the account is being deleted: the deletion waits for them, sees them, and deletes nothing", async () => {
    const userId = await giver("g");
    await world.stopCup();
    await world.rows(`INSERT INTO cup_donations VALUES ($1, 'gift', $2, 'Some Name', 50000, 'pending', 1)`, [userId, CUP_ID]);
    const taking = new Client({ connectionString: world.schema.url });
    await taking.connect();
    try {
      // As the wallet takes them: the balance is held, then the ledger is written.
      await taking.query("BEGIN");
      await taking.query(`SELECT balance FROM coin_balances WHERE user_id = $1 FOR UPDATE`, [userId]);
      const deleting = world.storage.hardDeleteUser(userId);
      expect(await Promise.race([deleting, new Promise((resolve) => setTimeout(() => resolve("waiting"), 300))])).toBe("waiting");
      await taking.query(`INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ('taken', $1, -50000, 'cup_donation', $2, 1)`, [userId, donationRef(CUP_ID, "gift")]);
      await taking.query(`UPDATE coin_balances SET balance = balance - 50000 WHERE user_id = $1`, [userId]);
      await taking.query("COMMIT");
      expect(await deleting).toBe("in_cup");
    } finally {
      await taking.end();
    }
    await expectKept(userId);
    await world.restart();
    expect(await donations()).toEqual([expect.objectContaining({ state: "confirmed" })]);
  });

  it("a donation that begins while the account is being deleted: nothing is taken, and no row is left under the name", async () => {
    const userId = await giver("g");
    await world.rows(`INSERT INTO login_attempts (id, user_id, username_tried, source, success, created_at) VALUES ('l', $1, 'g', 'web', 1, 1)`, [userId]);
    const blocker = new Client({ connectionString: world.schema.url });
    await blocker.connect();
    try {
      // Holds the deletion after it has looked at the donations and before it is done.
      await blocker.query("BEGIN");
      await blocker.query(`UPDATE login_attempts SET ip = 'x' WHERE id = 'l'`);
      const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      let deleting: Promise<unknown> | undefined;
      // The donation is decided, and before its row is written the deletion begins.
      const store = beforeFirst(world.store as CupStore, "openDonation", async () => {
        deleting = world.storage.hardDeleteUser(userId);
        await pause(200);
      });
      const racing = new CupService({ store, money: world.wallet, clock: world.clock.now });
      const giving = racing.donate({ userId, donationId: "gift", cupId: CUP_ID, amount: GIFT }).catch(() => "failed");
      expect(await Promise.race([giving, pause(600).then(() => "waiting")])).toBe("waiting");
      await blocker.query("COMMIT");
      expect(await deleting).toBe("deleted");
      expect(await giving).not.toEqual({ ok: true });
    } finally {
      await blocker.end();
    }
    expect(await donations()).toEqual([]);
    expect(await heldByCup()).toBe(0);
  });

  it("deleted and giving at the same instant, many times: either the account stays and its coins are in the fund, or it is gone and none are", async () => {
    const ids = await world.addAccounts(16, "r", 60_000);
    const seen = await Promise.all(
      ids.map(async (userId, index) => {
        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const [given, deleted] = await Promise.all([
          give(userId).then((result) => result.ok, () => false),
          wait(index * 10).then(() => world.storage.hardDeleteUser(userId))
        ]);
        return { userId, given, deleted };
      })
    );
    for (const { userId, given, deleted } of seen) expect(deleted, userId).toBe(given ? "in_cup" : "deleted");
    const stayed = seen.filter((row) => row.given).length;
    expect(await heldByCup()).toBe(stayed * GIFT);
    expect((await world.service.current()).cup.prizePool).toBe(cup.CUP_CONFIG.guarantee + (stayed * GIFT) / 2);
    // The cup's end finds books that fit.
    await world.finishedCup(9, 2);
    await world.settle();
    await world.restart();
    expect(await world.cup()).toMatchObject({ state: "paid" });
  });
});

describe("Weekly Cup: deleting an account that has given to a cup (SQLite)", () => {
  it("is refused while the cup holds its coins, in any state of the cup before it is paid; then the name goes and the donation stays", async () => {
    const file = join(tmpdir(), `cup-delete-giver-${process.pid}-${Date.now()}.sqlite`);
    const storage = new SqliteStorage({ filename: file });
    const db = new DatabaseSync(file);
    const states = (): unknown => db.prepare(`SELECT display_name, state FROM cup_donations`).all().map((row) => ({ ...row }));
    try {
      for (const id of ["u1", "u2"]) {
        await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      }
      db.exec(`INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee)
               VALUES ('c1', 'poker', '2026-12-19T10:00', 'Europe/Riga', 1, 'registration', 20000, 0)`);
      db.exec(`INSERT INTO cup_donations VALUES ('u1', 'd1', 'c1', 'u1', 50000, 'pending', 1), ('u2', 'd1', 'c1', 'u2', 50000, 'pending', 1)`);
      db.exec(`INSERT INTO coin_ledger (id, user_id, delta, reason, ref, created_at) VALUES ('l1', 'u1', -50000, 'cup_donation', 'c1:d1', 1)`);

      expect(await storage.hardDeleteUser("u2")).toBe("deleted");
      expect(await storage.hardDeleteUser("u1")).toBe("in_cup");
      db.exec(`UPDATE cup_donations SET state = 'confirmed' WHERE user_id = 'u1'`);
      for (const state of ["registration", "check_in", "running", "finished", "cancelled"]) {
        db.exec(`UPDATE cups SET state = '${state}', seed = ${state === "registration" ? "NULL" : "'aa'"}, seed_commit = ${state === "registration" ? "NULL" : "'bb'"}, stage_idx = ${state === "running" ? 0 : "NULL"}, cancel_reason = ${state === "cancelled" ? "'admin'" : "NULL"}`);
        expect(await storage.accountInCup("u1"), state).toBe(true);
        expect(await storage.hardDeleteUser("u1"), state).toBe("in_cup");
      }
      db.exec(`UPDATE cups SET state = 'paid', cancel_reason = NULL`);
      expect(await storage.accountInCup("u1")).toBe(false);
      expect(await storage.hardDeleteUser("u1")).toBe("deleted");
      expect(states()).toEqual([{ display_name: "Former player", state: "confirmed" }, { display_name: "Former player", state: "pending" }]);
    } finally {
      db.close();
      await storage.close();
      for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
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
