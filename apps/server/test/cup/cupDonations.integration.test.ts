import { cup } from "@domino-poker/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { donationRef } from "../../src/cup/cupLedger.js";
import type { CupMoney, CupService } from "../../src/cup/CupService.js";
import type { CupStore } from "../../src/cup/CupStore.js";
import { describeIfPostgres } from "./pgSchema.js";
import { beforeFirst, CUP_ID, FEE, OPENS, START, World } from "./world.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * A donation from its row to the fund or back, against real PostgreSQL and the
 * real wallet. What a settlement does with it: `cupDonationSettlement`.
 */

const GIFT = cup.donationAmount(50_000);
const RICH = 60_000;
const GUARANTEE = cup.CUP_CONFIG.guarantee;

/** The process died: nothing after this point runs. */
class Crash extends Error {}
const WRITES = new Set(["openDonation", "debitCupDonation", "moveDonation", "refundCupDonation"]);

/** A server that dies after `writesBeforeDeath` donation writes have reached the database. */
function mortal(writesBeforeDeath: number): { readonly written: string[]; readonly wrap: (ports: { store: CupStore; money: CupMoney }) => { store: CupStore; money: CupMoney } } {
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

describeIfPostgres("Weekly Cup: a donation is in the fund or back with who gave it (real PostgreSQL)", () => {
  let world: World;
  let service: CupService;

  beforeEach(async () => {
    world = await World.open();
    service = await world.instance();
    await service.wake();
  });

  afterEach(async () => {
    await world.expectBooksBalanced();
    await world.close();
  });

  const give = (by: CupService, userId: string, donationId = "gift", amount = GIFT) => by.donate({ userId, donationId, cupId: CUP_ID, amount });
  const fund = async (): Promise<number> => (await service.current()).cup.prizePool;
  const stateOf = async (userId: string): Promise<string | undefined> =>
    (await world.schema.sql.query<{ state: string }>(`SELECT state FROM cup_donations WHERE user_id = $1`, [userId])).rows[0]?.state;
  /** What the cup holds of the account's donations, by the ledger. */
  const heldOf = async (userId: string): Promise<number> =>
    Number((await world.schema.sql.query<{ held: string }>(`SELECT COALESCE(-SUM(delta), 0) AS held FROM coin_ledger WHERE user_id = $1 AND reason LIKE 'cup_donation%'`, [userId])).rows[0]!.held);
  const setCup = (state: "running" | "cancelled" | "refunded"): Promise<unknown> =>
    world.schema.sql.query(
      state === "running"
        ? `UPDATE cups SET state = 'running', stage_idx = 0, seed = 'aa', seed_commit = 'bb', rev = rev + 1 WHERE id = $1`
        : `UPDATE cups SET state = '${state}', cancel_reason = 'admin', rev = rev + 1 WHERE id = $1`,
      [CUP_ID]
    );

  /** All of it in the fund, or all of it with the account: there is no third. */
  async function expectWhole(userId: string): Promise<"in" | "back"> {
    const [state, held, balance] = [await stateOf(userId), await heldOf(userId), await world.balance(userId)];
    const isIn = state === "confirmed";
    expect({ held, balance }, `${userId}: ${state ?? "no row"}`).toEqual({ held: isIn ? GIFT : 0, balance: isIn ? RICH - GIFT : RICH });
    return isIn ? "in" : "back";
  }

  it("takes the whole donation, puts half of it into the fund, and keeps the giver's name", async () => {
    await world.addUser("giver", RICH);

    expect(await give(service, "giver")).toEqual({ ok: true });

    expect(await expectWhole("giver")).toBe("in");
    expect((await service.current()).cup).toMatchObject({ entries: 0, prizePool: GUARANTEE + 25_000, prizes: [112_500, 56_250, 33_750, 22_500] });
    const rows = await world.schema.sql.query(`SELECT cup_id, display_name, amount FROM cup_donations`);
    expect(rows.rows).toEqual([{ cup_id: CUP_ID, display_name: "giver", amount: GIFT }]);
    expect(await world.storage.listLedgerRefs("giver", "cup_donation")).toEqual([donationRef(CUP_ID, "gift")]);
  });

  it("a donation and a registration of one account are two things: a withdrawal returns the fee alone", async () => {
    await world.addUser("giver", RICH + FEE);
    await service.register("giver", CUP_ID);
    await give(service, "giver");
    expect(await fund()).toBe(GUARANTEE + FEE + 25_000);

    await service.withdraw("giver", CUP_ID);

    expect(await world.balance("giver")).toBe(RICH + FEE - GIFT);
    expect(await fund()).toBe(GUARANTEE + 25_000);
  });

  it("asked again it is one donation, after the start too; another amount under its id, too few coins, another cup and a closed cup are refused, and take nothing", async () => {
    await world.addUser("giver", RICH);
    expect(await give(service, "giver")).toEqual({ ok: true });
    expect(await give(service, "giver")).toEqual({ ok: true });
    expect(await give(service, "giver", "gift", cup.donationAmount(2))).toEqual({ ok: false, reason: "mismatch" });
    expect(await give(service, "giver", "more")).toEqual({ ok: false, reason: "insufficient_coins" });
    expect(await service.donate({ userId: "giver", donationId: "other", cupId: "cup-2026-W50", amount: cup.donationAmount(2) })).toEqual({ ok: false, reason: "not_current" });

    world.clock.now = OPENS;
    await service.wake();
    await world.addUser("late", RICH);
    expect(await give(service, "late")).toEqual({ ok: true });
    world.clock.now = START;
    await world.addUser("later", RICH);
    expect(await give(service, "later")).toEqual({ ok: false, reason: "closed" });
    expect(await give(service, "giver")).toEqual({ ok: true });

    expect([await expectWhole("giver"), await expectWhole("late"), await expectWhole("later")]).toEqual(["in", "in", "back"]);
    expect(await fund()).toBe(GUARANTEE + 50_000);
  });

  it("two requests at once: one id is one donation, and two ids take no more than the account has", async () => {
    await world.addUser("twice", RICH);
    await world.addUser("both", RICH);
    const other = await world.instance();

    expect(await Promise.all([give(service, "twice"), give(other, "twice")])).toEqual([{ ok: true }, { ok: true }]);
    const both = await Promise.all([give(service, "both", "a"), give(other, "both", "b")]);

    expect(both.filter((result) => result.ok)).toHaveLength(1);
    expect(await heldOf("twice")).toBe(GIFT);
    expect(await heldOf("both")).toBe(GIFT);
    expect(await world.balance("both")).toBe(RICH - GIFT);
    expect(await fund()).toBe(GUARANTEE + 50_000);
  });

  it("many accounts at once: every donation is in the fund", async () => {
    const ids = Array.from({ length: 8 }, (_unused, index) => `g${index}`);
    for (const id of ids) await world.addUser(id, RICH);
    expect((await Promise.all(ids.map((id) => give(service, id)))).every((result) => result.ok)).toBe(true);
    expect(await fund()).toBe(GUARANTEE + 8 * 25_000);
  });

  it.each<[string, "running" | "cancelled" | undefined, string[]]>([
    ["is still open", undefined, ["nothing: back", "openDonation: back", "openDonation+debitCupDonation: in"]],
    ["has started", "running", ["nothing: back", "openDonation: back", "openDonation+debitCupDonation: back"]],
    ["is cancelled", "cancelled", ["nothing: back", "openDonation: back", "openDonation+debitCupDonation: back"]]
  ])("a server that stops between any two writes, and starts again when the cup %s: all of it in the fund or all of it back", async (_when, state, expected) => {
    const seen: string[] = [];
    for (let writes = 0; writes < 3; writes += 1) {
      const userId = `u${writes}`;
      await world.addUser(userId, RICH);
      const fuse = mortal(writes);
      await expect(give(await world.instance({ wrap: fuse.wrap }), userId)).rejects.toBeInstanceOf(Crash);
      expect(fuse.written).toHaveLength(writes);
      seen.push(`${fuse.written.join("+") || "nothing"}: `);
    }
    if (state !== undefined) await setCup(state);

    const next = await world.instance();
    await next.wake();

    for (let writes = 0; writes < 3; writes += 1) seen[writes] += await expectWhole(`u${writes}`);
    expect(seen).toEqual(expected);
    // A second wake, and one more server, find nothing to do.
    await next.wake();
    await (await world.instance()).wake();
    for (let writes = 0; writes < 3; writes += 1) await expectWhole(`u${writes}`);
  });

  it.each(["pending", "confirmed"] as const)("a server that stops between any two writes of a refund of a %s donation: it goes back once", async (from) => {
    const seen: string[] = [];
    for (let writes = 0; writes <= 2; writes += 1) {
      const userId = `u${writes}`;
      await world.addUser(userId, RICH);
      await world.schema.sql.query(`UPDATE cups SET state = 'registration', cancel_reason = NULL WHERE id = $1`, [CUP_ID]);
      if (from === "confirmed") {
        await give(service, userId);
      } else {
        await expect(give(await world.instance({ wrap: mortal(2).wrap }), userId)).rejects.toBeInstanceOf(Crash);
      }
      await setCup("cancelled");
      const fuse = mortal(writes);
      const dying = await world.instance({ wrap: fuse.wrap });
      const died = await dying.wake().then(
        () => false,
        (error: unknown) => error instanceof Crash
      );
      expect(died).toBe(writes < 2);
      seen.push(`${fuse.written.join("+") || "nothing"} -> ${String(await stateOf(userId))}, ${await heldOf(userId)}`);

      await (await world.instance()).wake();

      expect(await expectWhole(userId)).toBe("back");
      expect(await stateOf(userId)).toBe("refunded");
    }
    expect(seen).toEqual([`nothing -> ${from}, 50000`, `refundCupDonation -> ${from}, 0`, "refundCupDonation+moveDonation -> refunded, 0"]);
  });

  it.each(["running", "cancelled"] as const)("the cup is %s right before the coins are taken, or right before they get into the fund: they come back, and the answer says so", async (state) => {
    for (const [userId, method] of [["a", "debitCupDonation"], ["b", "moveDonation"]] as const) {
      await world.schema.sql.query(`UPDATE cups SET state = 'registration', stage_idx = NULL, seed = NULL, seed_commit = NULL, cancel_reason = NULL WHERE id = $1`, [CUP_ID]);
      await world.addUser(userId, RICH);
      const close = async (): Promise<void> => void (await setCup(state));
      const raced = await world.instance({
        wrap: ({ store, money }) => (method === "moveDonation" ? { store: beforeFirst(store, method, close), money } : { store, money: beforeFirst(money, method, close) })
      });

      expect(await give(raced, userId)).toEqual({ ok: false, reason: "closed" });

      expect(await expectWhole(userId)).toBe("back");
    }
  });

  it("two servers that return the donations of a cancelled cup at the same time: each goes back once", async () => {
    const ids = ["a", "b", "c"];
    for (const id of ids) {
      await world.addUser(id, RICH);
      await give(service, id);
    }
    await setCup("cancelled");

    const servers = await Promise.all([world.instance(), world.instance(), world.instance()]);
    await Promise.all(servers.map((server) => server.wake()));

    for (const id of ids) {
      expect(await expectWhole(id)).toBe("back");
      expect(await world.storage.listLedgerRefs(id, "cup_donation_refund")).toHaveLength(1);
    }
  });

  it("a cup that a release without donations closed as refunded still returns them", async () => {
    await world.addUser("giver", RICH);
    await give(service, "giver");
    await setCup("refunded");

    await service.wake();

    expect(await expectWhole("giver")).toBe("back");
  });
});
