import { replayMatch } from "@domino-poker/core/classic";
import { afterEach, expect, it, vi } from "vitest";

import { reconcileClassic } from "../../src/classic/classicReconcile.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { ClassicWorld } from "./classicWorld.js";
import { balanceOf, balancedBooks, holdStates, ledgerOf, matchRow, movesOf, openBook, resultsOf, START_COINS, statsRow, type Book } from "./pgBook.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * Whole All Fives matches over sockets, with the real ledger and rows
 * underneath: the fees and prizes are Classic's, the statistics are its own.
 */

const FEE = 100;
const TARGET = 50;
const PEOPLE = ["ann", "ben", "cid", "dan"];

const statsOf = (book: Book, table: "classic_user_stats" | "fives_user_stats") => Promise.all(PEOPLE.map((userId) => statsRow(book, userId, table)));

describeIfPostgres("a paid All Fives match on the real ledger (PostgreSQL)", () => {
  let book: Book;

  afterEach(async () => {
    await book.close();
  });

  it("four people play it out: the pot is paid once, 70/30, each has a game of All Fives and none of Classic, and the stored moves replay it", async () => {
    book = await openBook("fives_table_full", PEOPLE);
    const world = new ClassicWorld({ money: book.money, fives: true, tables: "live", seeds: () => "fives-full-1" });
    const clients = await world.connectAll(PEOPLE, { fives: true });
    const roomId = await world.fivesMatch(clients, FEE, TARGET);

    await world.playOut(roomId, clients, () => clients[0]!.room()?.room.state !== "PLAYING");

    const matchId = `${roomId}:m1`;
    const results = await resultsOf(book, matchId);
    const byPlace = [...results].sort((a, b) => Number(a.place) - Number(b.place)).map((row) => String(row.user_id));
    expect(await Promise.all(byPlace.map((userId) => balanceOf(book, userId)))).toEqual([280, 120, 0, 0].map((prize) => START_COINS - FEE + prize));
    expect(await ledgerOf(book, roomId)).toEqual({ entry: 4 * FEE, refund: 0, payout: 4 * FEE });
    expect(await matchRow(book, matchId)).toEqual({ ended_normally: 1, burned: 0, paid_out: 1, ended: true });
    expect(Object.values(await holdStates(book))).toEqual(["paid", "paid", "paid", "paid"]);
    expect(clients[0]!.room()!.room).toMatchObject({ state: "RESULT", payout: { shares: results.map((row) => row.payout), burned: 0 } });

    const stats = await statsOf(book, "fives_user_stats");
    expect(stats).toMatchObject(PEOPLE.map((userId) => ({ games: 1, rated_games: 1, rated_wins: Number(userId === byPlace[0]) })));
    expect(await statsOf(book, "classic_user_stats")).toEqual([undefined, undefined, undefined, undefined]);

    const replayed = replayMatch({ rules: "fives", seed: "fives-full-1", target: TARGET }, (await movesOf(book, matchId)) as unknown[]);
    expect(replayed.ok && replayed.state).toMatchObject({ rules: "fives", totals: results.map((row) => row.points), phase: { kind: "matchOver" } });
  });

  it("the process dies in the middle of it: every fee still at the table comes back once, the leaver's burns, and nothing is counted", async () => {
    book = await openBook("fives_table_crash", PEOPLE);
    const world = new ClassicWorld({ money: book.money, fives: true, tables: "live", seeds: () => "fives-crash-1" });
    const clients = await world.connectAll(PEOPLE, { fives: true });
    const roomId = await world.fivesMatch(clients, FEE, 300);
    await world.playOut(roomId, clients, () => clients[0]!.fivesTable()!.table.turnId >= 6);
    clients[3]!.leave(roomId);
    await world.settle();
    await world.playOut(roomId, clients.slice(0, 3), () => clients[0]!.fivesTable()!.table.turnId >= 15);

    // The process dies here: its rooms and tables are gone, and the next one looks for what it owed, and looks again.
    const reconcile = () => reconcileClassic({ store: book.store, wallet: book.wallet, clock: () => book.now, isLive: () => false, log: (line) => book.logged.push(line) });
    expect(await reconcile()).toEqual({ refunded: 3, dropped: 0, abandoned: 1, paid: 0 });
    expect(await reconcile()).toEqual({ refunded: 0, dropped: 0, abandoned: 0, paid: 0 });

    expect(await Promise.all(PEOPLE.map((userId) => balanceOf(book, userId)))).toEqual([START_COINS, START_COINS, START_COINS, START_COINS - FEE]);
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 4 * FEE, out: 4 * FEE });
    expect(await matchRow(book, `${roomId}:m1`)).toMatchObject({ ended_normally: 0, ended: true });
    expect(await resultsOf(book, `${roomId}:m1`)).toEqual([]);
    expect(await statsOf(book, "fives_user_stats")).toEqual([undefined, undefined, undefined, undefined]);
  });
});
