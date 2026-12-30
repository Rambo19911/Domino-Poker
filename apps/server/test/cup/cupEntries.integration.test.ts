import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CupService } from "../../src/cup/CupService.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, OPENS, START, World, beforeFirst } from "./world.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const RICH = 3 * FEE;
/** Every race is run this many times, each with a fresh account, on two servers. */
const ROUNDS = 8;

describeIfPostgres("Weekly Cup: register, withdraw, check in (real PostgreSQL)", () => {
  let world: World;
  let one: CupService;
  let two: CupService;

  beforeEach(async () => {
    world = await World.open();
    one = await world.instance();
    two = await world.instance();
    await one.wake();
  });

  afterEach(async () => {
    await world.expectBooksBalanced();
    await world.close();
  });

  describe("register", () => {
    it("takes exactly the entry fee and leaves one entry", async () => {
      await world.addUser("u1", RICH);

      const result = await one.register("u1", CUP_ID);

      expect(result).toMatchObject({
        ok: true,
        view: {
          cup: { id: CUP_ID, entries: 1, checkedIn: 0, prizePool: 220_000 },
          me: {
            entry: { state: "registered", attempt: 1 },
            balance: RICH - FEE,
            actions: { register: { allowed: false, reason: "CUP_ALREADY_REGISTERED" }, withdraw: { allowed: true } }
          }
        }
      });
      expect(await world.balance("u1")).toBe(RICH - FEE);
      expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);
      expect(await world.cupLedger()).toEqual([
        { user_id: "u1", reason: "cup_entry", ref: `${CUP_ID}:1`, delta: -FEE }
      ]);
    });

    it("asked again, on any server, takes nothing more", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);

      const again = await two.register("u1", CUP_ID);
      await one.register("u1", CUP_ID);

      expect(again).toMatchObject({ ok: true, view: { me: { entry: { state: "registered", attempt: 1 } } } });
      expect(await world.balance("u1")).toBe(RICH - FEE);
      expect(await world.cupLedger()).toHaveLength(1);
      expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);
    });

    it("with one coin too few takes nothing and leaves no entry", async () => {
      await world.addUser("poor", FEE - 1);

      const result = await one.register("poor", CUP_ID);

      expect(result).toEqual({ ok: false, code: "CUP_INSUFFICIENT_COINS" });
      expect(await world.balance("poor")).toBe(FEE - 1);
      expect(await world.entries()).toEqual([]);
      expect(await world.cupLedger()).toEqual([]);
      expect((await one.current("poor")).me).toMatchObject({
        entry: null,
        actions: { register: { allowed: false, reason: "CUP_INSUFFICIENT_COINS" } }
      });
    });

    it("with exactly the fee leaves the account at zero", async () => {
      await world.addUser("exact", FEE);
      expect(await one.register("exact", CUP_ID)).toMatchObject({ ok: true });
      expect(await world.balance("exact")).toBe(0);
    });

    it("for a cup that is not the current one is refused and takes nothing", async () => {
      await world.addUser("u1", RICH);

      expect(await one.register("u1", "cup-2026-W50")).toEqual({ ok: false, code: "CUP_NOT_CURRENT" });
      expect(await one.withdraw("u1", "cup-2026-W50")).toEqual({ ok: false, code: "CUP_NOT_CURRENT" });
      expect(await one.checkIn("u1", "cup-2026-W50")).toEqual({ ok: false, code: "CUP_NOT_CURRENT" });
      expect(await world.balance("u1")).toBe(RICH);
      expect(await world.entries()).toEqual([]);
    });

    it("inside the check-in window is checked in at once", async () => {
      await world.addUser("late", RICH);
      world.clock.now = OPENS;

      const result = await one.register("late", CUP_ID);

      expect(result).toMatchObject({
        ok: true,
        view: { cup: { state: "check_in", entries: 1, checkedIn: 1 }, me: { entry: { state: "checked_in" } } }
      });
      expect(await world.balance("late")).toBe(RICH - FEE);
    });

    it("is open until the last millisecond before the start and closed from the start on", async () => {
      await world.addUser("last", RICH);
      await world.addUser("missed", RICH);
      world.clock.now = START - 1;
      expect(await one.register("last", CUP_ID)).toMatchObject({ ok: true });

      world.clock.now = START;
      expect(await one.register("missed", CUP_ID)).toEqual({ ok: false, code: "CUP_REGISTRATION_CLOSED" });
      expect(await world.balance("missed")).toBe(RICH);
      expect(await world.entries("missed")).toEqual([]);
    });
  });

  describe("withdraw", () => {
    it("returns the whole fee and frees the place", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);

      const result = await two.withdraw("u1", CUP_ID);

      expect(result).toMatchObject({
        ok: true,
        view: {
          cup: { entries: 0, prizePool: 200_000 },
          me: { entry: { state: "withdrawn", attempt: 1 }, balance: RICH, actions: { register: { allowed: true } } }
        }
      });
      expect(await world.balance("u1")).toBe(RICH);
      expect(await world.cupLedger()).toEqual([
        { user_id: "u1", reason: "cup_entry", ref: `${CUP_ID}:1`, delta: -FEE },
        { user_id: "u1", reason: "cup_refund", ref: `${CUP_ID}:1`, delta: FEE }
      ]);
    });

    it("asked again returns nothing more", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      await one.withdraw("u1", CUP_ID);

      expect(await two.withdraw("u1", CUP_ID)).toMatchObject({ ok: true, view: { me: { balance: RICH } } });
      expect(await world.balance("u1")).toBe(RICH);
      expect(await world.cupLedger()).toHaveLength(2);
    });

    it("is refused for an account that never registered", async () => {
      await world.addUser("u1", RICH);
      expect(await one.withdraw("u1", CUP_ID)).toEqual({ ok: false, code: "CUP_NOT_REGISTERED" });
      expect(await world.balance("u1")).toBe(RICH);
    });

    it("then registering again is a second attempt, and one fee is held in the end", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      await one.withdraw("u1", CUP_ID);

      const result = await two.register("u1", CUP_ID);

      expect(result).toMatchObject({ ok: true, view: { me: { entry: { state: "registered", attempt: 2 } } } });
      expect(await world.balance("u1")).toBe(RICH - FEE);
      expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 2, state: "registered" }]);
      expect(await world.cupLedger()).toEqual([
        { user_id: "u1", reason: "cup_entry", ref: `${CUP_ID}:1`, delta: -FEE },
        { user_id: "u1", reason: "cup_refund", ref: `${CUP_ID}:1`, delta: FEE },
        { user_id: "u1", reason: "cup_entry", ref: `${CUP_ID}:2`, delta: -FEE }
      ]);
    });

    it("one millisecond before check-in opens is allowed", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      world.clock.now = OPENS - 1;

      expect(await one.withdraw("u1", CUP_ID)).toMatchObject({ ok: true });
      expect(await world.balance("u1")).toBe(RICH);
      expect((await world.cups())[0]?.state).toBe("registration");
    });

    it("at the instant check-in opens the opening wins: the withdrawal is refused and the fee stays", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      world.clock.now = OPENS;

      expect(await one.withdraw("u1", CUP_ID)).toEqual({ ok: false, code: "CUP_WITHDRAW_CLOSED" });

      expect(await world.balance("u1")).toBe(RICH - FEE);
      expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);
      expect((await world.cups())[0]?.state).toBe("check_in");
      expect((await one.current("u1")).me?.actions).toEqual({
        register: { allowed: false, reason: "CUP_ALREADY_REGISTERED" },
        withdraw: { allowed: false, reason: "CUP_WITHDRAW_CLOSED" },
        checkIn: { allowed: true },
        donate: { allowed: false, reason: "CUP_INSUFFICIENT_COINS" }
      });
    });

    it("is refused once checked in", async () => {
      await world.addUser("u1", RICH);
      world.clock.now = OPENS;
      await one.register("u1", CUP_ID);

      expect(await one.withdraw("u1", CUP_ID)).toEqual({ ok: false, code: "CUP_WITHDRAW_CLOSED" });
      expect(await world.balance("u1")).toBe(RICH - FEE);
    });
  });

  describe("check in", () => {
    it("is one tap inside the window, and a second tap changes nothing", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      world.clock.now = OPENS;

      const first = await one.checkIn("u1", CUP_ID);
      const second = await two.checkIn("u1", CUP_ID);

      expect(first).toMatchObject({
        ok: true,
        view: { cup: { entries: 1, checkedIn: 1 }, me: { entry: { state: "checked_in", attempt: 1 } } }
      });
      expect(second).toMatchObject({ ok: true, view: { me: { entry: { state: "checked_in" } } } });
      expect(await world.balance("u1")).toBe(RICH - FEE);
      expect(await world.cupLedger()).toHaveLength(1);
    });

    it("is not open before the window", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      world.clock.now = OPENS - 1;

      expect(await one.checkIn("u1", CUP_ID)).toEqual({ ok: false, code: "CUP_CHECK_IN_NOT_OPEN" });
      expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);
    });

    it("works until the last millisecond before the start and is closed from the start on", async () => {
      await world.addUser("u1", RICH);
      await world.addUser("u2", RICH);
      await one.register("u1", CUP_ID);
      await one.register("u2", CUP_ID);
      world.clock.now = START - 1;
      expect(await one.checkIn("u1", CUP_ID)).toMatchObject({ ok: true });

      world.clock.now = START;
      expect(await one.checkIn("u2", CUP_ID)).toEqual({ ok: false, code: "CUP_CHECK_IN_CLOSED" });
      expect(await world.entries()).toEqual([
        { user_id: "u1", attempt: 1, state: "checked_in" },
        { user_id: "u2", attempt: 1, state: "registered" }
      ]);
    });

    it("needs a registration", async () => {
      await world.addUser("u1", RICH);
      world.clock.now = OPENS;
      expect(await one.checkIn("u1", CUP_ID)).toEqual({ ok: false, code: "CUP_NOT_REGISTERED" });
    });
  });

  describe("what everyone sees", () => {
    it("counts the field and the pool over all accounts", async () => {
      for (const id of ["a", "b", "c"]) {
        await world.addUser(id, RICH);
        await one.register(id, CUP_ID);
      }
      await one.withdraw("c", CUP_ID);
      world.clock.now = OPENS;
      await one.checkIn("a", CUP_ID);

      const view = await two.current();

      expect(view).toMatchObject({ now: OPENS, cup: { entries: 2, checkedIn: 1, prizePool: 240_000 } });
      expect("me" in view).toBe(false);
    });
  });

  describe("races", () => {
    it("two register calls racing for the same account take one fee and leave one entry", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const id = `racer-${round}`;
        await world.addUser(id, RICH);

        const results = await Promise.all([
          one.register(id, CUP_ID),
          two.register(id, CUP_ID),
          one.register(id, CUP_ID),
          two.register(id, CUP_ID)
        ]);

        expect(results.every((result) => result.ok)).toBe(true);
        expect(await world.balance(id)).toBe(RICH - FEE);
        expect(await world.entries(id)).toEqual([{ user_id: id, attempt: 1, state: "registered" }]);
        expect(await world.cupLedger(id)).toEqual([
          { user_id: id, reason: "cup_entry", ref: `${CUP_ID}:1`, delta: -FEE }
        ]);
      }
    });

    it("a paid room join racing a cup registration never takes the balance below zero", async () => {
      const roomFee = 10_000;
      for (let round = 0; round < ROUNDS * 2; round += 1) {
        const id = `tight-${round}`;
        const coins = FEE + roomFee - 5_000;
        await world.addUser(id, coins);

        const [room, cup] = await Promise.all([
          world.wallet.debitEntryFee(id, `room-entry-${round}`, roomFee, "room"),
          (round % 2 === 0 ? one : two).register(id, CUP_ID)
        ]);

        const balance = await world.balance(id);
        expect(balance).toBeGreaterThanOrEqual(0);
        if (cup.ok) {
          expect(room).toEqual({ ok: false, reason: "insufficient" });
          expect(balance).toBe(coins - FEE);
          expect(await world.expectLegal(id, coins)).toBe("in");
        } else {
          expect(cup).toEqual({ ok: false, code: "CUP_INSUFFICIENT_COINS" });
          expect(room).toEqual({ ok: true, balance: coins - roomFee });
          expect(balance).toBe(coins - roomFee);
          expect(await world.cupLedger(id)).toEqual([]);
          expect((await one.current(id)).me?.entry).toBeNull();
        }
      }
    });

    it("two cup registrations and the balance for one: the same account cannot pay twice", async () => {
      // One account, one fee's worth of coins, many calls: one fee at most.
      await world.addUser("single", FEE);
      const results = await Promise.all(
        Array.from({ length: 6 }, (_unused, index) => (index % 2 === 0 ? one : two).register("single", CUP_ID))
      );
      expect(results.every((result) => result.ok)).toBe(true);
      expect(await world.balance("single")).toBe(0);
      expect(await world.cupLedger("single")).toHaveLength(1);
    });

    it("withdraw racing withdraw refunds once", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        const id = `leaver-${round}`;
        await world.addUser(id, RICH);
        await one.register(id, CUP_ID);

        const results = await Promise.all([
          one.withdraw(id, CUP_ID),
          two.withdraw(id, CUP_ID),
          one.withdraw(id, CUP_ID)
        ]);

        expect(results.every((result) => result.ok)).toBe(true);
        expect(await world.balance(id)).toBe(RICH);
        expect(await world.entries(id)).toEqual([{ user_id: id, attempt: 1, state: "withdrawn" }]);
        expect(await world.cupLedger(id)).toEqual([
          { user_id: id, reason: "cup_entry", ref: `${CUP_ID}:1`, delta: -FEE },
          { user_id: id, reason: "cup_refund", ref: `${CUP_ID}:1`, delta: FEE }
        ]);
      }
    });

    it("register racing withdraw ends in the cup with one fee held, or out of it with none", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        // From nothing, from registered and from withdrawn: each start, both orders.
        for (const start of ["nothing", "registered", "withdrawn"] as const) {
          const id = `mixed-${start}-${round}`;
          await world.addUser(id, RICH);
          if (start !== "nothing") await one.register(id, CUP_ID);
          if (start === "withdrawn") await one.withdraw(id, CUP_ID);

          const calls = [one.register(id, CUP_ID), two.withdraw(id, CUP_ID)];
          await Promise.all(round % 2 === 0 ? calls : calls.reverse());

          const end = await world.expectLegal(id, RICH);
          const [entry] = await world.entries(id);
          // In the cup means registered; out of it means withdrawn, or never got in.
          expect(entry?.state, `${id} ended ${end}`).toBe(
            end === "in" ? "registered" : start === "nothing" && entry === undefined ? undefined : "withdrawn"
          );
        }
      }
    });

    it("a withdrawal racing the opening of check-in is either refunded or refused, never both", async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        await world.close();
        world = await World.open();
        // Two servers whose clocks differ by a millisecond around the opening.
        const early = await world.instance({ clock: { now: OPENS - 1 } });
        const onTime = await world.instance({ clock: { now: OPENS } });
        world.clock.now = OPENS - 1;
        await early.wake();
        await world.addUser("u1", RICH);
        await early.register("u1", CUP_ID);

        const [withdrawal] = await Promise.all([early.withdraw("u1", CUP_ID), onTime.wake()]);

        expect((await world.cups())[0]?.state).toBe("check_in");
        const end = await world.expectLegal("u1", RICH);
        if (withdrawal.ok) {
          expect(end).toBe("out");
          expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "withdrawn" }]);
        } else {
          expect(withdrawal).toEqual({ ok: false, code: "CUP_WITHDRAW_CLOSED" });
          expect(end).toBe("in");
          expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);
        }
      }
    });

    it("a cup that starts between the decision and the write takes no fee", async () => {
      await world.addUser("u1", RICH);
      world.clock.now = OPENS;
      await one.wake();
      const slow = await world.instance({
        wrap: ({ store, money }) => ({
          money,
          // What the slice that starts cups will do, at the worst moment for this call.
          store: beforeFirst(store, "openAttempt", async () => {
            await world.schema.sql.query(`UPDATE cups SET state = 'running', stage_idx = 0, rev = rev + 1`);
          })
        })
      });

      expect(await slow.register("u1", CUP_ID)).toEqual({ ok: false, code: "CUP_REGISTRATION_CLOSED" });

      expect(await world.balance("u1")).toBe(RICH);
      expect(await world.entries()).toEqual([]);
      expect(await world.cupLedger()).toEqual([]);
    });

    it("check-in that opens between the decision and the write refuses the withdrawal and keeps the fee", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      const onTime = await world.instance({ clock: { now: OPENS } });
      const early = await world.instance({
        clock: { now: OPENS - 1 },
        wrap: ({ store, money }) => ({ money, store: beforeFirst(store, "moveEntry", () => onTime.wake()) })
      });

      expect(await early.withdraw("u1", CUP_ID)).toEqual({ ok: false, code: "CUP_WITHDRAW_CLOSED" });

      expect((await world.cups())[0]?.state).toBe("check_in");
      expect(await world.entries()).toEqual([{ user_id: "u1", attempt: 1, state: "registered" }]);
      expect(await world.expectLegal("u1", RICH)).toBe("in");
    });

    it("an entry that another call moved first is read again, not written over", async () => {
      await world.addUser("u1", RICH);
      await one.register("u1", CUP_ID);
      // The same withdrawal arrives twice; the second finds the entry already withdrawn.
      const second = await world.instance({
        wrap: ({ store, money }) => ({
          money,
          store: beforeFirst(store, "moveEntry", async () => {
            await one.withdraw("u1", CUP_ID);
          })
        })
      });

      expect(await second.withdraw("u1", CUP_ID)).toMatchObject({
        ok: true,
        view: { me: { entry: { state: "withdrawn", attempt: 1 }, balance: RICH } }
      });
      expect(await world.cupLedger("u1")).toHaveLength(2);
    });

    it("many accounts registering and withdrawing at once leave the books balanced", async () => {
      const ids = Array.from({ length: 12 }, (_unused, index) => `crowd-${index}`);
      for (const id of ids) await world.addUser(id, RICH);

      await Promise.all(ids.map((id, index) => (index % 2 === 0 ? one : two).register(id, CUP_ID)));
      await Promise.all(
        ids.flatMap((id, index) =>
          index % 3 === 0 ? [one.withdraw(id, CUP_ID), two.register(id, CUP_ID)] : [two.register(id, CUP_ID)]
        )
      );

      for (const id of ids) await world.expectLegal(id, RICH);
      const view = await one.current();
      const inCup = (await world.entries()).filter((entry) => entry.state === "registered").length;
      expect(view.cup?.entries).toBe(inCup);
      expect(view.cup?.prizePool).toBe(200_000 + inCup * FEE);
    });
  });
});
