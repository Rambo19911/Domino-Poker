import { afterEach, describe, expect, it, vi } from "vitest";

import type { EntryFee } from "../../src/classic/ClassicStore.js";
import { reconcileClassic, type ReconcileReport } from "../../src/classic/classicReconcile.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { balanceOf, balancedBooks, holdStates, matchRow, openBook, START_COINS, type Book } from "./pgBook.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * 07, "Avārija katrā stāvoklī": the server stops with a room in each state;
 * the books are left exactly as the room's money steps had written them by
 * then; the reconcile loop runs as it does after a restart, when no room is
 * live. Fees held or banked come back, a leaver's fee stays lost, a match
 * that ended is paid, and every room's books balance. Twice is the same as once.
 */

const ROOM = "0b7d9a1e-room";
const FEE = 200;
const fee = (userId: string, n: number, seat: 0 | 1 | 2 | 3): EntryFee => ({ entryId: `${ROOM}:e${n}:s${seat}`, userId, roomId: ROOM, seat, fee: FEE });
const MATCH = `${ROOM}:m1`;

const nothing: ReconcileReport = { refunded: 0, dropped: 0, abandoned: 0, paid: 0 };

describeIfPostgres("the reconcile loop after a restart (PostgreSQL)", () => {
  let book: Book;

  afterEach(async () => {
    await book.close();
  });

  const reconcile = (isLive: (roomId: string) => boolean = () => false): Promise<ReconcileReport> =>
    reconcileClassic({ store: book.store, wallet: book.wallet, clock: () => book.now, isLive, log: (line) => book.logged.push(line) });

  /** Three fees taken, as in a room that waits or counts down. */
  async function seated(): Promise<EntryFee[]> {
    const entries = [fee("ann", 0, 0), fee("ben", 1, 1), fee("cid", 2, 2)];
    for (const one of entries) expect(await book.money.debit(one)).toBe(true);
    return entries;
  }

  /** The same three in a match, the third having left it. */
  async function playing(): Promise<EntryFee[]> {
    const entries = await seated();
    await book.money.begin({ matchId: MATCH, roomId: ROOM, rules: "classic", seed: "s", target: 100, fee: FEE, pot: 600, entryIds: entries.map((one) => one.entryId) });
    await book.money.forfeit(MATCH, entries[2]!.entryId);
    return entries;
  }

  const settlement = (entries: readonly EntryFee[]) => ({
    matchId: MATCH,
    paid: [entries[0]!.entryId, entries[1]!.entryId],
    forfeited: [entries[2]!.entryId],
    payouts: [
      { ref: `${MATCH}:0`, userId: "ann", amount: 420 },
      { ref: `${MATCH}:1`, userId: "ben", amount: 180 }
    ],
    burned: 0
  });

  it("WAITING or COUNTDOWN: every held fee comes back", async () => {
    book = await openBook("classic_rec_waiting", ["ann", "ben", "cid"]);
    await seated();

    expect(await reconcile()).toEqual({ ...nothing, refunded: 3 });

    for (const id of ["ann", "ben", "cid"]) expect(await balanceOf(book, id)).toBe(START_COINS);
    expect(Object.values(await holdStates(book))).toEqual(["refunded", "refunded", "refunded"]);
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 600, out: 600 });
    expect(await reconcile()).toEqual(nothing);
  });

  it("PLAYING: the banked fees come back, the leaver's stays lost and burns, and the match ended abnormally", async () => {
    book = await openBook("classic_rec_playing", ["ann", "ben", "cid"]);
    await playing();

    expect(await reconcile()).toEqual({ ...nothing, refunded: 2, abandoned: 1 });

    expect(await balanceOf(book, "ann")).toBe(START_COINS);
    expect(await balanceOf(book, "cid")).toBe(START_COINS - FEE);
    expect(await matchRow(book, MATCH)).toEqual({ ended_normally: 0, burned: FEE, paid_out: 0, ended: true });
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 600, out: 600 });
    expect(await reconcile()).toEqual(nothing);
  });

  it("RESULT after the payout: nothing to do", async () => {
    book = await openBook("classic_rec_result_paid", ["ann", "ben", "cid"]);
    const entries = await playing();
    await book.money.settle(settlement(entries));
    const before = await holdStates(book);

    expect(await reconcile()).toEqual(nothing);

    expect(await holdStates(book)).toEqual(before);
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE + 420);
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 600, out: 600 });
  });

  it("RESULT before the payout: the prizes decided at the end are paid, once", async () => {
    book = await openBook("classic_rec_result_unpaid", ["ann", "ben", "cid"]);
    const entries = await playing();
    // The settlement is written; the server stops before the first prize moves.
    await book.store.settleMatch(settlement(entries), book.now);

    expect(await reconcile()).toEqual({ ...nothing, paid: 1 });

    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE + 420);
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 180);
    expect(await matchRow(book, MATCH)).toEqual({ ended_normally: 1, burned: 0, paid_out: 1, ended: true });
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 600, out: 600 });
    expect(await reconcile()).toEqual(nothing);
  });

  describe("RESULT with the first winner's account deleted before they were paid", () => {
    it.each([
      { what: "the server stopped before any prize: the second has theirs", secondPaid: false },
      { what: "it hangs like that since an earlier release, the second paid already: nobody is paid twice", secondPaid: true }
    ])("$what, and the match comes to its end", async ({ secondPaid }) => {
      book = await openBook("classic_rec_winner_gone", ["ann", "ben", "cid"]);
      const planned = settlement(await playing());
      await book.store.settleMatch(planned, book.now);
      if (secondPaid) await book.wallet.payClassicPrize("ben", `${MATCH}:1`, 180);
      expect(await book.storage.hardDeleteUser("ann")).toBe("deleted");

      expect(await reconcile()).toEqual({ ...nothing, paid: 1 });

      expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 180);
      expect(await balanceOf(book, "cid")).toBe(START_COINS - FEE);
      expect(await matchRow(book, MATCH)).toMatchObject({ paid_out: 1 });
      expect(book.logged.filter((line) => line.includes("failed"))).toEqual([]);
      expect(await reconcile()).toEqual(nothing);
      expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 180);
    });

    it("both winners deleted: nothing is left to pay, and the match comes to its end", async () => {
      book = await openBook("classic_rec_winners_gone", ["ann", "ben", "cid"]);
      await book.store.settleMatch(settlement(await playing()), book.now);
      for (const id of ["ann", "ben"]) await book.storage.hardDeleteUser(id);

      expect(await reconcile()).toEqual({ ...nothing, paid: 1 });
      expect(await reconcile()).toEqual(nothing);
    });
  });

  it("a prize that fails does not hold up the other winner's, and is paid on the next pass", async () => {
    book = await openBook("classic_rec_prize_retry", ["ann", "ben", "cid"]);
    await book.store.settleMatch(settlement(await playing()), book.now);
    vi.spyOn(book.wallet, "payClassicPrize").mockRejectedValueOnce(new Error("down"));

    expect(await reconcile()).toEqual(nothing);
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE);
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 180);

    expect(await reconcile()).toEqual({ ...nothing, paid: 1 });
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE + 420);
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 180);
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 600, out: 600 });
  });

  it("REMATCH: the new fees come back, the last match's stay settled", async () => {
    book = await openBook("classic_rec_rematch", ["ann", "ben", "cid"]);
    const entries = await playing();
    await book.money.settle(settlement(entries));
    await book.money.debit(fee("ann", 3, 0));
    await book.money.debit(fee("ben", 4, 1));

    expect(await reconcile()).toEqual({ ...nothing, refunded: 2 });

    expect(await holdStates(book)).toMatchObject({ [`${ROOM}:e3:s0`]: "refunded", [`${ROOM}:e4:s1`]: "refunded", [`${ROOM}:e0:s0`]: "paid" });
    expect(await balancedBooks(book, ROOM)).toEqual({ fees: 1000, out: 1000 });
  });

  it("a debit cut off before its answer: returned if the ledger took it, dropped if it did not", async () => {
    book = await openBook("classic_rec_pending", ["ann", "ben"]);
    await book.store.holdPending(fee("ann", 0, 0), book.now);
    await book.wallet.debitClassicEntry("ann", `${ROOM}:e0:s0`, FEE);
    await book.store.holdPending(fee("ben", 1, 1), book.now);

    expect(await reconcile()).toEqual({ ...nothing, refunded: 1, dropped: 1 });

    expect(await holdStates(book)).toEqual({ [`${ROOM}:e0:s0`]: "refunded" });
    expect(await balanceOf(book, "ann")).toBe(START_COINS);
    expect(await balanceOf(book, "ben")).toBe(START_COINS);
  });

  it("leaves a live room's fees and match alone", async () => {
    book = await openBook("classic_rec_live", ["ann", "ben", "cid"]);
    await playing();
    const before = await holdStates(book);

    expect(await reconcile((roomId) => roomId === ROOM)).toEqual(nothing);

    expect(await holdStates(book)).toEqual(before);
    expect(await matchRow(book, MATCH)).toMatchObject({ ended: false });
  });

  it("a refund that fails is tried again on the next pass and the others go on", async () => {
    book = await openBook("classic_rec_retry", ["ann", "ben"]);
    await book.money.debit(fee("ann", 0, 0));
    await book.money.debit(fee("ben", 1, 1));
    const real = book.wallet.refundClassicEntry.bind(book.wallet);
    const spy = vi.spyOn(book.wallet, "refundClassicEntry").mockImplementationOnce(() => Promise.reject(new Error("down")));

    expect(await reconcile()).toEqual({ ...nothing, refunded: 1 });
    spy.mockImplementation(real);
    expect(await reconcile()).toEqual({ ...nothing, refunded: 1 });

    expect(await balanceOf(book, "ann")).toBe(START_COINS);
    expect(await balanceOf(book, "ben")).toBe(START_COINS);
    expect(book.logged.some((line) => line.includes("reconcile"))).toBe(true);
  });
});
