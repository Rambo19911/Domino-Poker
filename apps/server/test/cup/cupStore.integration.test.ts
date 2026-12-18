import { cup as cupRules } from "@domino-poker/shared";
import { Client } from "pg";
import { afterEach, beforeEach, expect, it } from "vitest";

import type { CupService } from "../../src/cup/CupService.js";
import type { PostgresCupStore } from "../../src/cup/PostgresCupStore.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, OPENS, WEDNESDAY, World } from "./world.js";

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

  it("the current cup is the earliest one that is not over", async () => {
    const past = (id: string, startsAt: number, state: string, more: string): Promise<unknown> =>
      world.schema.sql.query(
        `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee, seed, seed_commit, cancel_reason)
         VALUES ($1, 'poker', 'x', 'Europe/Riga', $2, $3, 100, 0, ${more})`,
        [id, startsAt, state]
      );
    await past("cup-2026-W48", 100, "paid", `'aa', 'bb', NULL`);
    await past("cup-2026-W49", 200, "refunded", `NULL, NULL, 'min_field'`);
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
