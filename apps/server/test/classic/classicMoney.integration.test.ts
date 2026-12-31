import { afterEach, expect, it, vi } from "vitest";

import { LedgerMoney } from "../../src/classic/classicMoney.js";
import { reconcileClassic } from "../../src/classic/classicReconcile.js";
import type { ClassicStore, EntryFee } from "../../src/classic/ClassicStore.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { balanceOf, balancedBooks, holdStates, matchRow, openBook, START_COINS, type Book } from "./pgBook.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * Each of Classic's money steps against the real ledger and rows: a fee taken
 * and returned, a match banked, settled and cancelled. The rooms decide when;
 * this is how each step lands in the books, and what happens when a write fails.
 */

const ROOM = "6f1c0e52-room";
const FEE = 300;
const fee = (userId: string, n: number, seat: 0 | 1 | 2 | 3 = 0): EntryFee => ({ entryId: `${ROOM}:e${n}:s${seat}`, userId, roomId: ROOM, seat, fee: FEE });

/** A store whose one named write fails, as when the database drops a connection in it. */
function failing(method: keyof ClassicStore): (store: ClassicStore) => ClassicStore {
  return (store) =>
    new Proxy(store, {
      get: (target, key, receiver) => (key === method ? () => Promise.reject(new Error("connection lost")) : Reflect.get(target, key, receiver))
    });
}

describeIfPostgres("Classic money on the real ledger (PostgreSQL)", () => {
  let book: Book;

  afterEach(async () => {
    await book.close();
  });

  it("takes a seat's fee once and holds it; a fee the balance cannot cover leaves no row and moves nothing", async () => {
    book = await openBook("classic_money_fee", ["ann", "ben"]);
    expect(await book.money.debit(fee("ann", 0))).toBe(true);
    expect(await book.money.debit(fee("ann", 0))).toBe(true);
    await book.wallet.debitClassicEntry("ben", "elsewhere", START_COINS - 100);

    expect(await book.money.debit(fee("ben", 1, 1))).toBe(false);

    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE);
    expect(await balanceOf(book, "ben")).toBe(100);
    expect(await holdStates(book)).toEqual({ [`${ROOM}:e0:s0`]: "held" });
  });

  it("returns a fee once and marks its hold refunded", async () => {
    book = await openBook("classic_money_refund", ["ann"]);
    await book.money.debit(fee("ann", 0));

    await book.money.refund({ entryId: `${ROOM}:e0:s0`, userId: "ann", fee: FEE });
    await book.money.refund({ entryId: `${ROOM}:e0:s0`, userId: "ann", fee: FEE });

    expect(await balanceOf(book, "ann")).toBe(START_COINS);
    expect(await holdStates(book)).toEqual({ [`${ROOM}:e0:s0`]: "refunded" });
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: FEE, out: FEE });
  });

  it("banks a match, pays its winners, keeps a leaver's fee in the bank and records what burns", async () => {
    book = await openBook("classic_money_match", ["ann", "ben", "cid"]);
    const entries = [fee("ann", 0, 0), fee("ben", 1, 1), fee("cid", 2, 2)];
    for (const one of entries) await book.money.debit(one);
    const matchId = `${ROOM}:m1`;
    await book.money.begin({ matchId, roomId: ROOM, rules: "classic", seed: "seed", target: 100, fee: FEE, pot: 900, entryIds: entries.map((one) => one.entryId) });
    expect(Object.values(await holdStates(book))).toEqual(["banked", "banked", "banked"]);
    await book.money.forfeit(matchId, entries[2]!.entryId);

    await book.money.settle({
      matchId,
      paid: [entries[0]!.entryId, entries[1]!.entryId],
      forfeited: [entries[2]!.entryId],
      payouts: [{ ref: `${matchId}:1`, userId: "ben", amount: 630 }],
      burned: 270
    });

    expect(await holdStates(book)).toEqual({ [entries[0]!.entryId]: "paid", [entries[1]!.entryId]: "paid", [entries[2]!.entryId]: "forfeited" });
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 630);
    expect(await matchRow(book, matchId)).toEqual({ ended_normally: 1, burned: 270, paid_out: 1, ended: true });
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 900, out: 900 });
  });

  it("a prize that fails to be paid leaves the match unpaid, and the reconcile loop pays it once", async () => {
    book = await openBook("classic_money_prize_lost", ["ann", "ben"]);
    const entries = [fee("ann", 0, 0), fee("ben", 1, 1)];
    for (const one of entries) await book.money.debit(one);
    const matchId = `${ROOM}:m1`;
    await book.money.begin({ matchId, roomId: ROOM, rules: "classic", seed: "s", target: 100, fee: FEE, pot: 600, entryIds: entries.map((one) => one.entryId) });
    const wallet = book.wallet;
    const flaky = new LedgerMoney({
      store: book.store,
      wallet: {
        debitClassicEntry: (...args) => wallet.debitClassicEntry(...args),
        stillThere: (people) => wallet.stillThere(people),
        refundClassicEntry: (...args) => wallet.refundClassicEntry(...args),
        payClassicPrize: (userId, ref, amount) => (userId === "ann" ? Promise.reject(new Error("connection lost")) : wallet.payClassicPrize(userId, ref, amount))
      },
      clock: () => book.now,
      log: (line) => book.logged.push(line)
    });

    await flaky.settle({
      matchId,
      paid: entries.map((one) => one.entryId),
      forfeited: [],
      payouts: [
        { ref: `${matchId}:0`, userId: "ann", amount: 420 },
        { ref: `${matchId}:1`, userId: "ben", amount: 180 }
      ],
      burned: 0
    });
    expect(await matchRow(book, matchId)).toMatchObject({ paid_out: 0 });
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE);

    const report = await reconcileClassic({ store: book.store, wallet, clock: () => book.now, isLive: () => false, log: (line) => book.logged.push(line) });

    expect(report.paid).toBe(1);
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE + 420);
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 180);
    expect(await matchRow(book, matchId)).toMatchObject({ paid_out: 1 });
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 600, out: 600 });
  });

  it("says whose account has been deleted, and while that can not be read counts everybody as there", async () => {
    book = await openBook("classic_money_deleted", ["ann", "ben"]);
    for (const one of [fee("ann", 0, 0), fee("ben", 1, 1)]) await book.money.debit(one);
    await book.storage.hardDeleteUser("ann");

    expect(await book.money.deleted(["ben", "ann"])).toEqual(["ann"]);
    vi.spyOn(book.wallet, "stillThere").mockRejectedValueOnce(new Error("down"));
    expect(await book.money.deleted(["ben", "ann"])).toEqual([]);
  });

  it("a settlement that cannot be written pays nobody: the bank stays open for the reconcile loop to return", async () => {
    book = await openBook("classic_money_unsettled", ["ann"], failing("settleMatch"));
    await book.money.debit(fee("ann", 0));
    const matchId = `${ROOM}:m1`;
    await book.money.begin({ matchId, roomId: ROOM, rules: "classic", seed: "s", target: 100, fee: FEE, pot: FEE, entryIds: [`${ROOM}:e0:s0`] });

    await book.money.settle({ matchId, paid: [`${ROOM}:e0:s0`], forfeited: [], payouts: [{ ref: `${matchId}:0`, userId: "ann", amount: FEE }], burned: 0 });

    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE);
    expect(await holdStates(book)).toEqual({ [`${ROOM}:e0:s0`]: "banked" });
    expect(book.logged.join("\n")).toContain("settle");
  });

  it("a fee whose debit answer is lost is not given a seat, and its row stays pending for the reconcile loop", async () => {
    book = await openBook("classic_money_lost_answer", ["ann"]);
    const real = book.wallet.debitClassicEntry.bind(book.wallet);
    vi.spyOn(book.wallet, "debitClassicEntry").mockImplementation(async (...args) => {
      await real(...args);
      throw new Error("connection lost after commit");
    });

    expect(await book.money.debit(fee("ann", 0))).toBe(false);

    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE);
    expect(await holdStates(book)).toEqual({ [`${ROOM}:e0:s0`]: "pending" });
  });

  it("a hold row that cannot be written takes no fee", async () => {
    book = await openBook("classic_money_no_row", ["ann"], failing("holdPending"));

    expect(await book.money.debit(fee("ann", 0))).toBe(false);

    expect(await balanceOf(book, "ann")).toBe(START_COINS);
    expect(await holdStates(book)).toEqual({});
  });

  it("a cancelled match: the fees of those still seated come back, a leaver's fee burns", async () => {
    book = await openBook("classic_money_cancel", ["ann", "ben"]);
    const entries = [fee("ann", 0, 0), fee("ben", 1, 1)];
    for (const one of entries) await book.money.debit(one);
    const matchId = `${ROOM}:m1`;
    await book.money.begin({ matchId, roomId: ROOM, rules: "classic", seed: "s", target: 100, fee: FEE, pot: 600, entryIds: entries.map((one) => one.entryId) });
    await book.money.forfeit(matchId, entries[1]!.entryId);

    await book.money.refund({ entryId: entries[0]!.entryId, userId: "ann", fee: FEE });
    await book.money.cancel({ matchId, forfeited: [entries[1]!.entryId], burned: FEE });

    expect(await holdStates(book)).toEqual({ [entries[0]!.entryId]: "refunded", [entries[1]!.entryId]: "forfeited" });
    expect(await matchRow(book, matchId)).toEqual({ ended_normally: 0, burned: FEE, paid_out: 0, ended: true });
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 600, out: 600 });
  });

  it("a match in a free room has a row and ends normally with nothing to pay", async () => {
    book = await openBook("classic_money_free", []);
    const matchId = `${ROOM}:m1`;
    await book.money.begin({ matchId, roomId: ROOM, rules: "classic", seed: "s", target: 50, fee: 0, pot: 0, entryIds: [] });
    expect(await matchRow(book, matchId)).toEqual({ ended_normally: 0, burned: 0, paid_out: 0, ended: false });

    await book.money.settle({ matchId, paid: [], forfeited: [], payouts: [], burned: 0 });

    expect(await matchRow(book, matchId)).toEqual({ ended_normally: 1, burned: 0, paid_out: 1, ended: true });
  });
});
