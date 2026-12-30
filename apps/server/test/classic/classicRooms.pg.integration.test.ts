import { afterEach, expect, it, vi } from "vitest";

import { reconcileClassic } from "../../src/classic/classicReconcile.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { PURCHASE_REASON } from "../../src/wallet/WalletService.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { ClassicWorld } from "./classicWorld.js";
import { balanceOf, balancedBooks, holdStates, openBook, START_COINS, type Book } from "./pgBook.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * The rooms over sockets with the real ledger and rows underneath: the money
 * invariants of design 07 checked where the coins actually are. For every
 * room, the fees taken = prizes + burned + refunds, whatever the people did,
 * and a restart in the middle of a match leaves the books balanced too.
 */

const FEE = 100;
const PEOPLE = ["ann", "ben", "cid", "dan", "eve"];

describeIfPostgres("Classic rooms on the real ledger (PostgreSQL)", () => {
  let book: Book;

  afterEach(async () => {
    await book.close();
  });

  const reconcileAfterRestart = () =>
    reconcileClassic({ store: book.store, wallet: book.wallet, clock: () => book.now, isLive: () => false, log: (line) => book.logged.push(line) });

  it("double clicks, a lost race for a seat, a fee that cannot be paid, a leave, a leaver in the match: the books balance", async () => {
    book = await openBook("classic_rooms_pg", PEOPLE);
    const world = new ClassicWorld({ money: book.money });
    const [ann, ben, cid, dan, eve] = await world.connectAll(PEOPLE);
    const roomId = await world.roomOf(ann!, FEE);
    eve!.view(roomId);

    ben!.sit(roomId, 1);
    ben!.sit(roomId, 1);
    cid!.sit(roomId, 1);
    await book.wallet.debitClassicEntry("dan", "elsewhere:spent", START_COINS - FEE + 1);
    dan!.sit(roomId, 3);
    await world.settle();
    expect(ben!.errors()).toEqual(["already_seated"]);
    expect(dan!.errors()).toEqual(["insufficient_coins"]);

    ben!.leave(roomId);
    ben!.leave(roomId);
    await world.settle();
    ben!.sit(roomId, 1);
    cid!.sit(roomId, 2);
    eve!.sit(roomId, 3);
    await world.settle();
    await world.advance(10_000);
    expect(eve!.room()!.room).toMatchObject({ state: "PLAYING", pot: 4 * FEE });

    eve!.leave(roomId);
    await world.settle();
    world.rooms.matchEnded(roomId, `${roomId}:m1`, [2, 0, 1, 3]);
    world.rooms.matchEnded(roomId, `${roomId}:m1`, [2, 0, 1, 3]);
    await world.settle();

    expect(await balanceOf(book, "cid")).toBe(START_COINS - FEE + 280);
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE + 120);
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE);
    expect(await balanceOf(book, "eve")).toBe(START_COINS - FEE);
    expect(await balanceOf(book, "dan")).toBe(FEE - 1);
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 5 * FEE, out: 5 * FEE });

    // A restart now changes nothing: everything is settled.
    expect(await reconcileAfterRestart()).toEqual({ refunded: 0, dropped: 0, abandoned: 0, paid: 0 });
  });

  it("a Leave pressed while the link was lost and said after it: one refund before the match, one fee left in the pot during it, the books balance", async () => {
    book = await openBook("classic_rooms_pg_late_leave", PEOPLE);
    const world = new ClassicWorld({ money: book.money });
    const [ann, ben, cid, dan, eve] = await world.connectAll(PEOPLE);
    const roomId = await world.roomOf(ann!, FEE);
    ben!.sit(roomId, 1);
    cid!.sit(roomId, 2);
    dan!.sit(roomId, 3);
    await world.settle();

    // dan's seat is freed and paid back as the link goes; eve takes it, and the match begins.
    dan!.drop();
    await world.settle();
    const danBack = await world.connect("dan", { inPlaceOf: dan! });
    danBack.leave(roomId, null);
    await world.settle();
    eve!.sit(roomId, 3);
    await world.settle();
    await world.advance(10_000);
    expect(ann!.room()!.room).toMatchObject({ state: "PLAYING", pot: 4 * FEE });

    const matchId = `${roomId}:m1`;
    eve!.drop();
    await world.settle();
    const eveBack = await world.connect("eve", { inPlaceOf: eve! });
    eveBack.leave(roomId, matchId);
    eveBack.leave(roomId, matchId);
    await world.settle();
    world.rooms.matchEnded(roomId, matchId, [3, 0, 1, 2]);
    await world.settle();

    expect(await balanceOf(book, "dan")).toBe(START_COINS);
    expect(await balanceOf(book, "eve")).toBe(START_COINS - FEE);
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE + 280);
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE + 120);
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 5 * FEE, out: 5 * FEE });
    expect(await reconcileAfterRestart()).toEqual({ refunded: 0, dropped: 0, abandoned: 0, paid: 0 });
  });

  it("a restart in the middle of a match: the bank comes back, the leaver's fee burns, the books balance", async () => {
    book = await openBook("classic_rooms_pg_crash", PEOPLE);
    const world = new ClassicWorld({ money: book.money });
    const [ann, ben, cid, dan] = await world.connectAll(PEOPLE.slice(0, 4));
    const roomId = await world.roomOf(ann!, FEE);
    ben!.sit(roomId, 1);
    cid!.sit(roomId, 2);
    dan!.sit(roomId, 3);
    await world.settle();
    await world.advance(10_000);
    dan!.leave(roomId);
    await world.settle();

    // The process dies: its rooms are gone with it, and the next one reconciles.
    expect(await reconcileAfterRestart()).toEqual({ refunded: 3, dropped: 0, abandoned: 1, paid: 0 });

    for (const userId of ["ann", "ben", "cid"]) expect(await balanceOf(book, userId)).toBe(START_COINS);
    expect(await balanceOf(book, "dan")).toBe(START_COINS - FEE);
    expect(Object.values(await holdStates(book)).sort()).toEqual(["forfeited", "refunded", "refunded", "refunded"]);
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 4 * FEE, out: 4 * FEE });
  });

  it("a look kept in the database is on the seat, and one saved in the middle of a match reaches the others without touching the match", async () => {
    book = await openBook("classic_rooms_pg_looks", PEOPLE);
    const [STEEL, GOLD] = ["frame.brushed-steel", "frame.gold-casino"];
    for (const frame of [STEEL, GOLD]) await book.wallet.purchaseItem("ann", frame!, 1, PURCHASE_REASON.avatar_frame);
    const world = new ClassicWorld({ money: book.money, looks: (userId) => loadouts.resolvePublicLoadout(userId) });
    const loadouts: LoadoutService = new LoadoutService({
      store: book.storage,
      wallet: book.wallet,
      clock: () => book.now,
      onChange: (userId) => void world.gateway.refreshLoadout(userId)
    });
    await loadouts.save("ann", { frame: STEEL });
    const [ann, ben, cid, dan, eve] = await world.connectAll(PEOPLE);
    const roomId = await world.roomOf(ann!, FEE);
    eve!.view(roomId);
    [ben!, cid!, dan!].forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();
    await world.advance(10_000);
    await vi.waitFor(() => expect(eve!.room()!.room).toMatchObject({ state: "PLAYING", seats: [{ name: "ann", loadout: { frame: STEEL } }, {}, {}, {}] }));

    expect(await loadouts.save("ann", { frame: GOLD })).toMatchObject({ ok: true });

    for (const client of [ann!, ben!, cid!, dan!, eve!]) {
      await vi.waitFor(() => expect(client.room()!.room).toMatchObject({ state: "PLAYING", pot: 4 * FEE, seats: [{ name: "ann", loadout: { frame: GOLD } }, {}, {}, {}] }));
    }
    world.rooms.matchEnded(roomId, `${roomId}:m1`, [0, 1, 2, 3]);
    await world.settle();
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 4 * FEE, out: 4 * FEE });
  });

  it("a deploy closes the rooms and returns every fee before the process ends", async () => {
    book = await openBook("classic_rooms_pg_deploy", PEOPLE);
    const world = new ClassicWorld({ money: book.money });
    const [ann, ben, cid, dan] = await world.connectAll(PEOPLE.slice(0, 4));
    const waiting = await world.roomOf(ann!, FEE);
    ben!.sit(waiting, 1);
    const playing = await world.roomOf(cid!, FEE);
    dan!.sit(playing, 1);
    cid!.say({ type: "CLASSIC_ADD_BOT", roomId: playing, seat: 2 });
    cid!.say({ type: "CLASSIC_ADD_BOT", roomId: playing, seat: 3 });
    await world.settle();
    await world.advance(10_000);

    await world.rooms.stop();

    for (const userId of PEOPLE) expect(await balanceOf(book, userId), userId).toBe(START_COINS);
    expect(await balancedBooks(book, waiting)).toEqual({ fees: 2 * FEE, out: 2 * FEE });
    expect(await balancedBooks(book, playing)).toEqual({ fees: 2 * FEE, out: 2 * FEE });
    expect(await reconcileAfterRestart()).toEqual({ refunded: 0, dropped: 0, abandoned: 0, paid: 0 });
  });
});
