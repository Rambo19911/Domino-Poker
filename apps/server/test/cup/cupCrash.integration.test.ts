import { createHash } from "node:crypto";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { CupMoney, CupService } from "../../src/cup/CupService.js";
import type { CupStore } from "../../src/cup/CupStore.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, FEE, OPENS, SEED_A, SEED_B, World, hexOf } from "./world.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const RICH = 3 * FEE;
const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** The process died: nothing after this point runs. */
class Crash extends Error {}

/** Every call of a cup service that changes the database or the ledger. */
const WRITES = new Set(["createCup", "openCheckIn", "openAttempt", "moveEntry", "debitCupEntry", "refundCupEntry"]);

/**
 * A server that dies after `writesBeforeDeath` writes have reached the database:
 * the next write, and everything after it, never happens. `written` lists the
 * writes that did happen, in order.
 */
function mortal(writesBeforeDeath: number): {
  readonly written: string[];
  readonly wrap: (ports: { store: CupStore; money: CupMoney }) => { store: CupStore; money: CupMoney };
} {
  const written: string[] = [];
  let dead = false;
  const guard = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(inner, name) {
        const value = Reflect.get(inner, name) as unknown;
        if (typeof value !== "function") return value;
        return async (...parts: unknown[]) => {
          const isWrite = WRITES.has(String(name));
          if (dead || (isWrite && written.length >= writesBeforeDeath)) {
            dead = true;
            throw new Crash(`died before ${String(name)}`);
          }
          const result = (await Reflect.apply(value, inner, parts)) as unknown;
          if (isWrite) written.push(String(name));
          return result;
        };
      }
    });
  return { written, wrap: ({ store, money }) => ({ store: guard(store), money: guard(money) }) };
}

describeIfPostgres("Weekly Cup: a crash between any two writes (real PostgreSQL)", () => {
  let world: World;
  let healthy: CupService;

  beforeEach(async () => {
    world = await World.open();
    healthy = await world.instance({ seed: SEED_B });
  });

  afterEach(async () => {
    await world.expectBooksBalanced();
    await world.close();
  });

  /**
   * Runs `operation` on a server that dies after 0, 1, 2, ... writes, each time for a
   * fresh account, until one run survives. `afterCrash` sees every broken run.
   */
  async function crashAtEveryWrite(input: {
    readonly prepare: (userId: string) => Promise<void>;
    readonly operation: (dying: CupService, userId: string) => Promise<unknown>;
    readonly afterCrash: (userId: string, written: readonly string[]) => Promise<void>;
  }): Promise<readonly string[]> {
    for (let writes = 0; writes < 10; writes += 1) {
      const userId = `user-${writes}`;
      await world.addUser(userId, RICH);
      await input.prepare(userId);
      const fuse = mortal(writes);
      const dying = await world.instance({ wrap: fuse.wrap });
      try {
        await input.operation(dying, userId);
        return fuse.written;
      } catch (error) {
        expect(error).toBeInstanceOf(Crash);
        expect(fuse.written).toHaveLength(writes);
        await input.afterCrash(userId, fuse.written);
      }
    }
    throw new Error("the operation never finished");
  }

  it("register: after a crash at any point the next wake leaves the account in the cup with one fee, or out with none", async () => {
    await healthy.wake();
    const seen: string[] = [];

    const written = await crashAtEveryWrite({
      prepare: async () => undefined,
      operation: (dying, userId) => dying.register(userId, CUP_ID),
      afterCrash: async (userId, done) => {
        await healthy.wake();
        const end = await world.expectLegal(userId, RICH);
        // The fee decides: once it was taken, the registration is finished.
        expect(end).toBe(done.includes("debitCupEntry") ? "in" : "out");
        seen.push(`${done.join("+") || "nothing"} -> ${end}`);
        // A second wake, and one from another server, find nothing more to do.
        await healthy.wake();
        await (await world.instance()).wake();
        expect(await world.expectLegal(userId, RICH)).toBe(end);
      }
    });

    expect(written).toEqual(["openAttempt", "debitCupEntry", "moveEntry"]);
    expect(seen).toEqual(["nothing -> out", "openAttempt -> out", "openAttempt+debitCupEntry -> in"]);
  });

  it("register: the account asking again after a crash, before any wake, pays one fee in total", async () => {
    await healthy.wake();

    await crashAtEveryWrite({
      prepare: async () => undefined,
      operation: (dying, userId) => dying.register(userId, CUP_ID),
      afterCrash: async (userId) => {
        expect(await healthy.register(userId, CUP_ID)).toMatchObject({
          ok: true,
          view: { me: { entry: { state: "registered", attempt: 1 }, balance: RICH - FEE } }
        });
        expect(await world.expectLegal(userId, RICH)).toBe("in");
        expect(await world.cupLedger(userId)).toHaveLength(1);
      }
    });
  });

  it("a second tap that lands between the fee and the entry is told registered, not that coins are missing", async () => {
    await healthy.wake();
    // Exactly one fee: after the first tap took it, the balance alone would say "too few coins".
    await world.addUser("double-tap", FEE);
    const firstTap = await world.instance({ wrap: mortal(2).wrap });
    let landed = false;
    const secondTap = await world.instance({
      wrap: ({ store, money }) => ({
        store,
        money: {
          debitCupDonation: (...parts) => money.debitCupDonation(...parts),
          refundCupDonation: (...parts) => money.refundCupDonation(...parts),
          debitCupEntry: (...parts) => money.debitCupEntry(...parts),
          refundCupEntry: (...parts) => money.refundCupEntry(...parts),
          // The first tap takes its fee while the second is reading the balance.
          getBalance: async (userId) => {
            if (!landed) {
              landed = true;
              await expect(firstTap.register("double-tap", CUP_ID)).rejects.toBeInstanceOf(Crash);
            }
            return money.getBalance(userId);
          }
        }
      })
    });

    const result = await secondTap.register("double-tap", CUP_ID);

    expect(result).toMatchObject({ ok: true, view: { me: { entry: { state: "registered", attempt: 1 }, balance: 0 } } });
    expect(await world.expectLegal("double-tap", FEE)).toBe("in");
  });

  it("register in the check-in window: a fee taken before the crash is checked in by the repair", async () => {
    world.clock.now = OPENS;
    await healthy.wake();
    await world.addUser("late", RICH);
    const fuse = mortal(2);
    const dying = await world.instance({ wrap: fuse.wrap });

    await expect(dying.register("late", CUP_ID)).rejects.toBeInstanceOf(Crash);
    expect(await world.entries("late")).toEqual([{ user_id: "late", attempt: 1, state: "pending" }]);
    expect(await world.balance("late")).toBe(RICH - FEE);

    await healthy.wake();

    expect(await world.entries("late")).toEqual([{ user_id: "late", attempt: 1, state: "checked_in" }]);
    expect(await world.expectLegal("late", RICH)).toBe("in");
  });

  it("withdraw: after a crash at any point the next wake leaves the fee held with the entry, or returned without it", async () => {
    await healthy.wake();
    const seen: string[] = [];

    const written = await crashAtEveryWrite({
      prepare: async (userId) => {
        await healthy.register(userId, CUP_ID);
      },
      operation: (dying, userId) => dying.withdraw(userId, CUP_ID),
      afterCrash: async (userId, done) => {
        await healthy.wake();
        const end = await world.expectLegal(userId, RICH);
        // The entry row decides: once it says withdrawn, the fee goes back.
        expect(end).toBe(done.includes("moveEntry") ? "out" : "in");
        seen.push(`${done.join("+") || "nothing"} -> ${end}`);
        await healthy.wake();
        await (await world.instance()).wake();
        expect(await world.expectLegal(userId, RICH)).toBe(end);
        expect((await world.cupLedger(userId)).filter((row) => row.reason === "cup_refund").length).toBe(
          end === "out" ? 1 : 0
        );
      }
    });

    expect(written).toEqual(["moveEntry", "refundCupEntry"]);
    expect(seen).toEqual(["nothing -> in", "moveEntry -> out"]);
  });

  it("withdraw: the account asking again after a crash, before any wake, gets the fee back once", async () => {
    await healthy.wake();

    await crashAtEveryWrite({
      prepare: async (userId) => {
        await healthy.register(userId, CUP_ID);
      },
      operation: (dying, userId) => dying.withdraw(userId, CUP_ID),
      afterCrash: async (userId) => {
        expect(await healthy.withdraw(userId, CUP_ID)).toMatchObject({ ok: true, view: { me: { balance: RICH } } });
        expect(await world.expectLegal(userId, RICH)).toBe("out");
        expect(await world.cupLedger(userId)).toHaveLength(2);
      }
    });
  });

  it("two servers repairing the same half-done commands at once repair them once", async () => {
    await healthy.wake();
    await world.addUser("half-in", RICH);
    await world.addUser("half-out", RICH);
    await healthy.register("half-out", CUP_ID);
    await expect((await world.instance({ wrap: mortal(2).wrap })).register("half-in", CUP_ID)).rejects.toBeInstanceOf(
      Crash
    );
    await expect(
      (await world.instance({ wrap: mortal(1).wrap })).withdraw("half-out", CUP_ID)
    ).rejects.toBeInstanceOf(Crash);
    const other = await world.instance();

    await Promise.all([healthy.wake(), other.wake(), healthy.wake(), other.wake()]);

    expect(await world.expectLegal("half-in", RICH)).toBe("in");
    expect(await world.expectLegal("half-out", RICH)).toBe("out");
    expect(await world.cupLedger("half-out")).toHaveLength(2);
  });

  it("an entry whose repair fails does not hold up the others, and the wake says that it failed", async () => {
    await healthy.wake();
    for (const id of ["a-stuck", "b-fine"]) {
      await world.addUser(id, RICH);
      await expect((await world.instance({ wrap: mortal(2).wrap })).register(id, CUP_ID)).rejects.toBeInstanceOf(Crash);
    }
    const limping = await world.instance({
      wrap: ({ store, money }) => ({
        money,
        store: new Proxy(store, {
          get(inner, name) {
            const value = Reflect.get(inner, name) as unknown;
            if (name !== "moveEntry" || typeof value !== "function") return value;
            return async (input: { userId: string }) => {
              if (input.userId === "a-stuck") throw new Error("this row cannot be written right now");
              return (await Reflect.apply(value, inner, [input])) as unknown;
            };
          }
        })
      })
    });

    await expect(limping.wake()).rejects.toThrow("this row cannot be written right now");

    expect(await world.expectLegal("b-fine", RICH)).toBe("in");
    expect(await world.entries("a-stuck")).toEqual([{ user_id: "a-stuck", attempt: 1, state: "pending" }]);
    await healthy.wake();
    expect(await world.expectLegal("a-stuck", RICH)).toBe("in");
  });

  it("creating the cup: a server that dies before the write leaves nothing, and the next wake creates it", async () => {
    const fuse = mortal(0);
    await expect((await world.instance({ wrap: fuse.wrap })).wake()).rejects.toBeInstanceOf(Crash);
    expect(await world.cups()).toEqual([]);

    await healthy.wake();

    expect(await world.cups()).toEqual([{ id: CUP_ID, state: "registration", rev: 0, seed: null, seed_commit: null }]);
  });

  it("opening check-in is one write: a server that dies before it loses its seed, and the next wake opens with its own", async () => {
    await healthy.wake();
    world.clock.now = OPENS;
    const fuse = mortal(0);
    const dying = await world.instance({ seed: SEED_A, wrap: fuse.wrap });

    await expect(dying.wake()).rejects.toBeInstanceOf(Crash);
    expect(await world.cups()).toEqual([{ id: CUP_ID, state: "registration", rev: 0, seed: null, seed_commit: null }]);

    await healthy.wake();
    await healthy.wake();

    // State, seed and commitment arrive together or not at all.
    expect(await world.cups()).toEqual([
      { id: CUP_ID, state: "check_in", rev: 1, seed: hexOf(SEED_B), seed_commit: sha256Hex(SEED_B) }
    ]);
  });

  it("opening check-in: a server that dies right after the write has opened it, and nobody opens it again", async () => {
    await healthy.wake();
    world.clock.now = OPENS;
    const fuse = mortal(1);
    const dying = await world.instance({ seed: SEED_A, wrap: fuse.wrap });

    await dying.wake();
    expect(fuse.written).toEqual(["openCheckIn"]);
    await healthy.wake();

    expect(await world.cups()).toEqual([
      { id: CUP_ID, state: "check_in", rev: 1, seed: hexOf(SEED_A), seed_commit: sha256Hex(SEED_A) }
    ]);
  });

  it("a fee that was taken too late, for a cup that has started meanwhile, goes back", async () => {
    await healthy.wake();
    world.clock.now = OPENS;
    await healthy.wake();
    await world.addUser("too-late", RICH);
    await expect((await world.instance({ wrap: mortal(2).wrap })).register("too-late", CUP_ID)).rejects.toBeInstanceOf(
      Crash
    );
    // What the slice that starts cups will do. Nothing in this slice moves a cup past check-in.
    await world.schema.sql.query(`UPDATE cups SET state = 'running', stage_idx = 0, rev = rev + 1 WHERE id = $1`, [
      CUP_ID
    ]);

    await healthy.wake();

    expect(await world.entries("too-late")).toEqual([{ user_id: "too-late", attempt: 1, state: "withdrawn" }]);
    expect(await world.expectLegal("too-late", RICH)).toBe("out");
    expect(await world.cupLedger("too-late")).toHaveLength(2);
  });
});
