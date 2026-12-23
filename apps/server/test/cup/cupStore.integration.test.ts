import { cup as cupRules, parsePublicKey } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { CupService } from "../../src/cup/CupService.js";
import type { PostgresCupStore } from "../../src/cup/PostgresCupStore.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, OPENS, WEDNESDAY, World } from "./world.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const RICH = 3 * FEE;
const OPEN: readonly cupRules.CupState[] = ["registration", "check_in"];

/** The guards of the store, one at a time: what it refuses to write when a row is not as the caller thinks. */
describeIfPostgres("Weekly Cup store guards (real PostgreSQL)", () => {
  let world: World;
  let store: PostgresCupStore;
  let service: CupService;

  beforeEach(async () => {
    world = await World.open();
    store = world.store();
    service = await world.instance();
    await service.wake();
    await world.addUser("u1", RICH);
  });

  afterEach(async () => {
    await world.close();
  });

  const key = { cupId: CUP_ID, userId: "u1" };
  const seed = { seed: "aa".repeat(32), seedCommitment: "bb".repeat(32) };

  it("opening check-in needs the revision the caller read: a stale one changes nothing", async () => {
    expect(await store.openCheckIn({ cupId: CUP_ID, rev: 1, ...seed })).toBe(false);
    expect(await store.openCheckIn({ cupId: "cup-2026-W50", rev: 0, ...seed })).toBe(false);
    expect(await world.cups()).toEqual([{ id: CUP_ID, state: "registration", rev: 0, seed: null, seed_commit: null }]);

    expect(await store.openCheckIn({ cupId: CUP_ID, rev: 0, ...seed })).toBe(true);
    expect(await store.openCheckIn({ cupId: CUP_ID, rev: 0, ...seed, seed: "cc".repeat(32) })).toBe(false);
    expect(await store.openCheckIn({ cupId: CUP_ID, rev: 1, ...seed, seed: "cc".repeat(32) })).toBe(false);
    expect(await world.cups()).toEqual([
      { id: CUP_ID, state: "check_in", rev: 1, seed: seed.seed, seed_commit: seed.seedCommitment }
    ]);
  });

  it("opening check-in needs a cup in registration, even at the right revision", async () => {
    await world.schema.sql.query(`UPDATE cups SET state = 'cancelled', cancel_reason = 'test' WHERE id = $1`, [CUP_ID]);

    expect(await store.openCheckIn({ cupId: CUP_ID, rev: 0, ...seed })).toBe(false);
    expect((await world.cups())[0]).toMatchObject({ state: "cancelled", rev: 0, seed: null });
  });

  it("creating a cup that exists changes nothing, not even its state", async () => {
    await store.openCheckIn({ cupId: CUP_ID, rev: 0, ...seed });
    await store.createCup(cupRules.newCup(WEDNESDAY));
    expect((await world.cups())[0]).toMatchObject({ id: CUP_ID, state: "check_in", rev: 1, seed: seed.seed });
  });

  /** A cup of another week, written as a played or cancelled cup leaves it. */
  const past = (id: string, startsAt: number, state: string, more: string): Promise<unknown> =>
    world.schema.sql.query(
      `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit, cancel_reason)
       VALUES ($1, 'poker', 'local-' || $1, 'Europe/Riga', $2, $3, 100, 1000, ${more})`,
      [id, startsAt, state]
    );

  it("the current cup is the earliest one that is not over", async () => {
    await past("cup-2026-W48", 100, "paid", `'aa', 'bb', NULL`);
    await past("cup-2026-W49", 200, "refunded", `NULL, NULL, 'below_min_field'`);
    expect((await store.currentCup())?.id).toBe(CUP_ID);

    await past("cup-2026-W50", 300, "finished", `'aa', 'bb', NULL`);
    expect((await store.currentCup())?.id).toBe("cup-2026-W50");
    expect((await store.cupsInRegistration()).map((row) => row.id)).toEqual([CUP_ID]);
    expect(await store.getCup("cup-2026-W47")).toBeUndefined();
  });

  it("an attempt is opened once, and only from nothing or from the withdrawn attempt right before it", async () => {
    expect(await store.openAttempt({ ...key, attempt: 1, cupStates: OPEN })).toBe("done");
    expect(await store.openAttempt({ ...key, attempt: 1, cupStates: OPEN })).toBe("done");
    expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "pending" }]);
    // Not from an attempt that is still open, and not from one that holds a place.
    expect(await store.openAttempt({ ...key, attempt: 2, cupStates: OPEN })).toBe("entry_changed");
    await world.schema.sql.query(`UPDATE cup_entries SET state = 'registered'`);
    expect(await store.openAttempt({ ...key, attempt: 2, cupStates: OPEN })).toBe("entry_changed");
    expect(await store.openAttempt({ ...key, attempt: 1, cupStates: OPEN })).toBe("entry_changed");
    expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);

    await world.schema.sql.query(`UPDATE cup_entries SET state = 'withdrawn'`);
    // Not by skipping an attempt, and not by opening the withdrawn attempt again.
    expect(await store.openAttempt({ ...key, attempt: 3, cupStates: OPEN })).toBe("entry_changed");
    expect(await store.openAttempt({ ...key, attempt: 1, cupStates: OPEN })).toBe("entry_changed");
    expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "withdrawn" }]);
    expect(await store.openAttempt({ ...key, attempt: 2, cupStates: OPEN })).toBe("done");
    expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 2, state: "pending" }]);
  });

  it("no attempt is opened in a cup that is not in one of the given states", async () => {
    expect(await store.openAttempt({ ...key, attempt: 1, cupStates: ["check_in"] })).toBe("cup_state");
    expect(await store.openAttempt({ ...key, cupId: "cup-2026-W50", attempt: 1, cupStates: OPEN })).toBe("cup_state");
    expect(await world.entries()).toEqual([]);
  });

  it("an entry moves only from the state and the attempt the caller read, in a cup that still allows it", async () => {
    await service.register("u1", CUP_ID);
    const move = { ...key, attempt: 1, from: "registered", to: "withdrawn", cupStates: ["registration"] } as const;

    expect(await store.moveEntry({ ...move, from: "pending" })).toBe("entry_changed");
    expect(await store.moveEntry({ ...move, attempt: 2 })).toBe("entry_changed");
    expect(await store.moveEntry({ ...move, userId: "nobody" })).toBe("entry_changed");
    expect(await store.moveEntry({ ...move, cupStates: ["check_in", "running"] })).toBe("cup_state");
    expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);

    expect(await store.moveEntry(move)).toBe("done");
    expect(await store.moveEntry(move)).toBe("entry_changed");
    expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "withdrawn" }]);
  });

  it("a write of an entry waits for a change of the cup's state in flight, and then sees it", async () => {
    await service.register("u1", CUP_ID);
    const opening = new Client({ connectionString: world.schema.url });
    await opening.connect();
    try {
      const pid = (await opening.query<{ pid: number }>(`SELECT pg_backend_pid() AS pid`)).rows[0]?.pid;
      // Check-in is being opened: its transaction has changed the cup row and not committed yet.
      await opening.query("BEGIN");
      await opening.query(
        `UPDATE cups SET state = 'check_in', rev = rev + 1, seed = 'aa', seed_commit = 'bb' WHERE id = $1`,
        [CUP_ID]
      );

      const withdrawal = store.moveEntry({
        ...key,
        attempt: 1,
        from: "registered",
        to: "withdrawn",
        cupStates: ["registration"]
      });
      // Not a sleep: ask the database until it shows a session blocked by the opening one.
      let waiting = 0;
      for (let asked = 0; asked < 5_000 && waiting === 0; asked += 1) {
        const blocked = await world.schema.sql.query(
          `SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`,
          [pid]
        );
        waiting = blocked.rowCount ?? 0;
      }
      expect(waiting, "the entry write did not wait for the cup row").toBeGreaterThan(0);

      await opening.query("COMMIT");
      expect(await withdrawal).toBe("cup_state");
      expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);
    } finally {
      await opening.end();
    }
  });

  it("reads the fee of the current attempt from the ledger: taken, returned, or not there", async () => {
    expect(await store.account(key)).toEqual({ entry: undefined, payment: undefined });

    await store.openAttempt({ ...key, attempt: 1, cupStates: OPEN });
    expect(await store.account(key)).toEqual({ entry: { attempt: 1, state: "pending" }, payment: undefined });

    world.clock.now = WEDNESDAY + 5;
    await service.register("u1", CUP_ID);
    expect(await store.account(key)).toEqual({
      entry: { attempt: 1, state: "registered" },
      payment: { at: WEDNESDAY + 5, amount: FEE, refunded: false }
    });

    await service.withdraw("u1", CUP_ID);
    expect(await store.account(key)).toEqual({
      entry: { attempt: 1, state: "withdrawn" },
      payment: { at: WEDNESDAY + 5, amount: FEE, refunded: true }
    });

    // The next attempt has its own fee: the rows of the first are not its payment.
    await store.openAttempt({ ...key, attempt: 2, cupStates: OPEN });
    expect(await store.account(key)).toEqual({ entry: { attempt: 2, state: "pending" }, payment: undefined });
  });

  it("lists as half done exactly the entries whose fee is held without a place", async () => {
    for (const id of ["in", "out", "unpaid", "half-in", "half-out"]) await world.addUser(id, RICH);
    await service.register("in", CUP_ID);
    await service.register("out", CUP_ID);
    await service.withdraw("out", CUP_ID);
    await store.openAttempt({ cupId: CUP_ID, userId: "unpaid", attempt: 1, cupStates: OPEN });
    expect(await store.unsettled()).toEqual([]);

    await store.openAttempt({ cupId: CUP_ID, userId: "half-in", attempt: 1, cupStates: OPEN });
    await world.wallet.debitCupEntry("half-in", `${CUP_ID}:1`, FEE);
    await service.register("half-out", CUP_ID);
    await store.moveEntry({
      cupId: CUP_ID,
      userId: "half-out",
      attempt: 1,
      from: "registered",
      to: "withdrawn",
      cupStates: OPEN
    });

    expect(await store.unsettled()).toEqual([
      { cupId: CUP_ID, userId: "half-in" },
      { cupId: CUP_ID, userId: "half-out" }
    ]);
    await service.wake();
    expect(await store.unsettled()).toEqual([]);
    await world.expectBooksBalanced();
  });

  const entered = async (cupId: string, userId: string, state: string, more: Record<string, unknown> = {}): Promise<void> => {
    await world.schema.sql.query(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ($1, $1, $1, 'scrypt$fake', 'avatar-01', 1, 1) ON CONFLICT DO NOTHING`,
      [userId]
    );
    await world.schema.sql.query(
      `INSERT INTO cup_entries (cup_id, user_id, attempt, state, display_name, final_place, prize, out_stage) VALUES ($1, $2, 1, $3, $4, $5, $6, $7)`,
      [cupId, userId, state, more.name ?? null, more.place ?? null, more.prize ?? null, more.out ?? null]
    );
  };

  it("the cups from a week on, by week: what T1 is decided from", async () => {
    await past("cup-2026-W50", 300, "paid", `'aa', 'bb', NULL`);
    await past("cup-2026-W52", 100, "refunded", `NULL, NULL, 'below_min_field'`);
    await past("cup-2027-W01", 200, "registration", `NULL, NULL, NULL`);

    expect((await store.cupsFrom(CUP_ID)).map((row) => [row.id, row.state])).toEqual([
      [CUP_ID, "registration"],
      ["cup-2026-W52", "refunded"],
      ["cup-2027-W01", "registration"]
    ]);
    expect((await store.cupsFrom("cup-2026-W52")).map((row) => row.id)).toEqual(["cup-2026-W52", "cup-2027-W01"]);
    expect(await store.cupsFrom("cup-2027-W02")).toEqual([]);
  });

  it("no cup was settled last while none is over", async () => {
    expect(await store.lastSettled()).toBeUndefined();
    await past("cup-2026-W50", 300, "finished", `'aa', 'bb', NULL`);
    await past("cup-2026-W49", 200, "cancelled", `'aa', 'bb', 'below_min_field'`);

    expect(await store.lastSettled()).toBeUndefined();
  });

  it("the cup settled last is the over one with the latest start: a paid cup with its seed, its field and the four places of its final", async () => {
    await past("cup-2026-W48", 100, "paid", `'11', '22', NULL`);
    await past("cup-2026-W50", 300, "paid", `'aa', 'bb', NULL`);
    await past("cup-2026-W49", 200, "refunded", `'cc', 'dd', 'below_min_field'`);
    // It is the start that counts, as for the current cup, not the week the cup is named after.
    await past("cup-2026-W51-moved", 250, "refunded", `'ee', 'ff', 'below_min_field'`);
    const places = [
      ["w3", 3, 30],
      ["w1", 1, 50],
      ["w4", 4, 10],
      ["w2", 2, 40]
    ] as const;
    for (const [userId, place, prize] of places) {
      await entered("cup-2026-W50", userId, "finalist", { name: `Shown ${userId}`, place, prize });
    }
    await entered("cup-2026-W50", "out", "eliminated", { name: "Shown out", out: 0 });
    await entered("cup-2026-W50", "absent", "no_show");
    await entered("cup-2026-W50", "gone", "withdrawn");
    // Another cup's finalist is not this cup's.
    await entered("cup-2026-W48", "w1", "finalist", { name: "Older", place: 1, prize: 7 });

    const last = await store.lastSettled();

    // These accounts were made without a key: showing them gives each one, and keeps it.
    const keys = new Map((await world.schema.sql.query<{ id: string; public_key: string | null }>(`SELECT id, public_key FROM users WHERE id LIKE 'w_'`)).rows.map((row) => [row.id, row.public_key]));
    expect(new Set(keys.values()).size).toBe(4);
    expect([...keys.values()].every((key) => parsePublicKey(key) !== null)).toBe(true);
    expect(last).toEqual({
      id: "cup-2026-W50",
      localStart: "local-cup-2026-W50",
      timeZone: "Europe/Riga",
      startsAt: 300,
      entryFee: 100,
      guarantee: 1000,
      field: { entries: 6, checkedIn: 5 },
      state: "paid",
      seedCommitment: "bb",
      seed: "aa",
      places: [1, 2, 3, 4].map((place) => ({ place, publicKey: keys.get(`w${place}`), name: `Shown w${place}`, prize: { 1: 50, 2: 40, 3: 30, 4: 10 }[place] }))
    });
  });

  it("a refunded cup that was settled last: its reason, and its seed if it ever had one", async () => {
    await past("cup-2026-W49", 200, "paid", `'aa', 'bb', NULL`);
    await past("cup-2026-W50", 300, "refunded", `'cc', 'dd', 'below_min_field'`);
    await entered("cup-2026-W50", "there", "checked_in");
    await entered("cup-2026-W50", "absent", "no_show");
    const common = { localStart: "local-cup-2026-W50", timeZone: "Europe/Riga", entryFee: 100, guarantee: 1000, state: "refunded", cancelReason: "below_min_field" };

    expect(await store.lastSettled()).toEqual({ ...common, id: "cup-2026-W50", startsAt: 300, field: { entries: 2, checkedIn: 1 }, seedCommitment: "dd", seed: "cc" });

    // Cancelled before its check-in opened: there was never a seed. Two cups with one start: the later week is the last.
    await past("cup-2026-W51-early", 300, "refunded", `NULL, NULL, 'below_min_field'`);
    expect(await store.lastSettled()).toEqual({ ...common, id: "cup-2026-W51-early", localStart: "local-cup-2026-W51-early", startsAt: 300, field: { entries: 0, checkedIn: 0 }, seedCommitment: null, seed: null });
  });

  it("the prize of an account's entry is read with it, once the cup has written one", async () => {
    await past("cup-2026-W50", 300, "paid", `'aa', 'bb', NULL`);
    await entered("cup-2026-W50", "champion", "finalist", { name: "Shown", place: 1, prize: 500 });
    await entered("cup-2026-W50", "out", "eliminated", { name: "Shown out", out: 1 });

    expect(await store.account({ cupId: "cup-2026-W50", userId: "champion" })).toEqual({
      entry: { attempt: 1, state: "finalist" },
      payment: undefined,
      standing: { kind: "finalist", place: 1 },
      prize: 500
    });
    expect(await store.account({ cupId: "cup-2026-W50", userId: "out" })).toEqual({ entry: { attempt: 1, state: "eliminated" }, payment: undefined, standing: { kind: "eliminated", stage: 1 }, prize: undefined });
    expect(await store.account({ cupId: "cup-2026-W50", userId: "nobody" })).toEqual({ entry: undefined, payment: undefined, standing: undefined, prize: undefined });
  });

  it("counts who holds a place and who has checked in", async () => {
    for (const id of ["a", "b", "c", "d"]) {
      await world.addUser(id, RICH);
      await service.register(id, CUP_ID);
    }
    await service.withdraw("d", CUP_ID);
    world.clock.now = OPENS;
    await service.checkIn("a", CUP_ID);
    await store.openAttempt({ ...key, attempt: 1, cupStates: OPEN });

    expect(await store.field(CUP_ID)).toEqual({ entries: 3, checkedIn: 1 });
    expect(await store.field("cup-2026-W50")).toEqual({ entries: 0, checkedIn: 0 });
  });
});
