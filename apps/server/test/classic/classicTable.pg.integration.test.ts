import { CLASSIC_CONFIG, replayClassic, type ClassicCommand } from "@domino-poker/core/classic";
import { afterEach, expect, it, vi } from "vitest";

import { reconcileClassic } from "../../src/classic/classicReconcile.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { type Client, ClassicWorld, firstLegal } from "./classicWorld.js";
import { balanceOf, balancedBooks, holdStates, matchRow, movesOf, openBook, resultsOf, START_COINS, statsRow, type Book } from "./pgBook.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

/**
 * Whole matches played at the real tables over sockets, with the real ledger
 * and rows underneath (04, row 6c): the prizes of design 07 where the coins
 * are, for every way the eligible can stand at the end, the results and the
 * statistics the match leaves, and a restart in the middle of a live match.
 */

const FEE = 100;
const TARGET = 50;

/** A paid room of `people` and, in the seats left, the owner's bots; its countdown run. */
async function playing(world: ClassicWorld, people: readonly Client[]): Promise<string> {
  const roomId = await world.roomOf(people[0]!, FEE, TARGET);
  for (const seat of [1, 2, 3] as const) {
    const person = people[seat];
    if (person === undefined) people[0]!.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    else person.sit(roomId, seat);
  }
  await world.settle();
  await world.advance(CLASSIC_CONFIG.countdownMs);
  expect(people[0]!.room()!.room.state).toBe("PLAYING");
  return roomId;
}

const over = (client: Client) => (): boolean => client.room()?.room.state !== "PLAYING";

describeIfPostgres("whole matches at the table on the real ledger (PostgreSQL)", () => {
  let book: Book;

  afterEach(async () => {
    await book.close();
  });

  it("four registered people play it out: 70/30 to the best two, the books balance, a rated game for each, and the stored moves replay it", async () => {
    const people = ["ann", "ben", "cid", "dan"];
    book = await openBook("classic_table_full", people);
    const world = new ClassicWorld({ money: book.money, tables: "live", seeds: () => "pg-full-1" });
    const clients = await world.connectAll(people);
    const roomId = await playing(world, clients);

    await world.playOut(roomId, clients, over(clients[0]!));

    const matchId = `${roomId}:m1`;
    const results = await resultsOf(book, matchId);
    const byPlace = [...results].sort((a, b) => Number(a.place) - Number(b.place)).map((row) => String(row.user_id));
    expect(await balanceOf(book, byPlace[0]!)).toBe(START_COINS - FEE + 280);
    expect(await balanceOf(book, byPlace[1]!)).toBe(START_COINS - FEE + 120);
    for (const loser of byPlace.slice(2)) expect(await balanceOf(book, loser)).toBe(START_COINS - FEE);
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 4 * FEE, out: 4 * FEE });
    expect(Object.values(await holdStates(book))).toEqual(["paid", "paid", "paid", "paid"]);
    expect(await matchRow(book, matchId)).toEqual({ ended_normally: 1, burned: 0, paid_out: 1, ended: true });

    expect(results.map((row) => [row.player, row.outcome])).toEqual(people.map(() => ["human", "finished"]));
    expect(results.find((row) => row.place === 1)).toMatchObject({ payout: 280 });
    // What the room shows each seat was paid is what the books say it was paid.
    expect(clients[0]!.room()!.room).toMatchObject({ state: "RESULT", payout: { shares: results.map((row) => row.payout), burned: 0 } });
    expect(await statsRow(book, byPlace[0]!)).toMatchObject({ games: 1, place1: 1, rated_games: 1, rated_wins: 1 });
    expect(await statsRow(book, byPlace[3]!)).toMatchObject({ games: 1, place4: 1, rated_games: 1, rated_wins: 0 });

    const replayed = replayClassic({ seed: "pg-full-1", target: TARGET }, (await movesOf(book, matchId)) as ClassicCommand[]);
    expect(replayed.ok && replayed.state.phase.kind).toBe("matchOver");
    expect(replayed.ok && replayed.state.totals).toEqual(results.map((row) => row.points));
  });

  it("a match with reactions in it leaves the same rows as one without", async () => {
    const played = async (reacting: boolean): Promise<unknown> => {
      book = await openBook(`classic_table_react_${String(reacting)}`, ["ann", "ben"]);
      await book.wallet.purchaseItem("ann", "stickers.moods", 1, "store_purchase");
      const world = new ClassicWorld({ money: book.money, tables: "live", seeds: () => "pg-react", listOwned: (userId) => book.wallet.listOwnedItems(userId) });
      const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
      const roomId = await playing(world, [ann, ben]);
      if (reacting) {
        ann.react(roomId, "sticker.sleepy");
        await vi.waitFor(() => expect(ben.reactions()).toEqual(["0 sticker.sleepy"]));
      }
      await world.playOut(roomId, [ann, ben], over(ann), (client) => {
        if (reacting) client.react(roomId, "🙂");
        return firstLegal(client);
      });
      expect(ben.reactions().length > 3).toBe(reacting);
      const matchId = `${roomId}:m1`;
      return {
        match: await matchRow(book, matchId),
        results: await resultsOf(book, matchId),
        moves: await movesOf(book, matchId),
        stats: [await statsRow(book, "ann"), await statsRow(book, "ben")],
        balances: [await balanceOf(book, "ann"), await balanceOf(book, "ben")],
        endedAt: world.clock.now()
      };
    };
    const quiet = await played(false);
    await book.close();
    expect(await played(true)).toEqual(quiet);
  });

  it("a match with gifts in it leaves the same rows, prizes and books as one without; only who gave has fewer coins", async () => {
    const played = async (giving: boolean) => {
      book = await openBook(`classic_table_gift_${String(giving)}`, ["ann", "ben"]);
      const world = new ClassicWorld({ money: book.money, tables: "live", seeds: () => "pg-gift", purse: book.wallet });
      const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
      const roomId = await playing(world, [ann, ben]);
      if (giving) {
        ann.give(roomId, 1, 1);
        ann.give(roomId, 1, 1);
        await vi.waitFor(() => expect([ann.gifts(), ben.gifts()]).toEqual([["0>1 gift.espresso", "0>1 gift.espresso"], ["0>1 gift.espresso"]]));
      }
      const { pot } = ann.room()!.room;
      await world.playOut(roomId, [ann, ben], over(ann));
      const matchId = `${roomId}:m1`;
      return {
        rows: {
          pot,
          match: await matchRow(book, matchId),
          results: await resultsOf(book, matchId),
          moves: await movesOf(book, matchId),
          stats: [await statsRow(book, "ann"), await statsRow(book, "ben")],
          holds: await holdStates(book),
          books: await balancedBooks(book, roomId),
          payout: ann.room()!.room.payout,
          endedAt: world.clock.now()
        },
        balances: [await balanceOf(book, "ann"), await balanceOf(book, "ben")]
      };
    };
    const quiet = await played(false);
    await book.close();
    const loud = await played(true);
    expect(quiet.rows.pot).toBe(2 * FEE);
    expect(loud.rows).toEqual(quiet.rows);
    expect(loud.balances).toEqual([quiet.balances[0]! - 500, quiet.balances[1]]);
  });

  // The seeds are the ones where ann, playing alone against three bots after ben leaves, ends 1st, 2nd, 3rd and 4th.
  it.each([
    { seed: "lone-7", place: 1, prize: 2 * FEE, burned: 0 },
    { seed: "lone-2", place: 2, prize: 60, burned: 140 },
    { seed: "lone-0", place: 3, prize: 0, burned: 2 * FEE },
    { seed: "lone-4", place: 4, prize: 0, burned: 2 * FEE }
  ])("the lone eligible ends $place: paid $prize by absolute place, $burned burns, the leaver's fee stays in the bank (J9, J17, J17a)", async ({ seed, place, prize, burned }) => {
    book = await openBook(`classic_table_lone_${place}`, ["ann", "ben"]);
    const world = new ClassicWorld({ money: book.money, tables: "live", seeds: () => seed });
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await playing(world, [ann!, ben!]);
    await world.playOut(roomId, [ann!, ben!], () => ann!.table()!.table.turnId >= 3);
    ben!.leave(roomId);
    await world.settle();

    await world.playOut(roomId, [ann!], over(ann!));

    const matchId = `${roomId}:m1`;
    expect((await resultsOf(book, matchId)).map((row) => [row.place, row.outcome, row.payout]).slice(0, 2)).toEqual([
      [place, "finished", prize],
      [expect.any(Number), "left", 0]
    ]);
    expect(await balanceOf(book, "ann")).toBe(START_COINS - FEE + prize);
    expect(await balanceOf(book, "ben")).toBe(START_COINS - FEE);
    expect(await matchRow(book, matchId)).toMatchObject({ burned, ended_normally: 1 });
    expect(ann!.room()!.room).toMatchObject({ state: "RESULT", payout: { shares: [prize, 0, 0, 0], burned } });
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 2 * FEE, out: 2 * FEE });
    expect(await statsRow(book, "ben")).toMatchObject({ games: 1, left_games: 1, rated_games: 0 });
  });

  it("nobody eligible at the end - one left, one away: the whole bank burns, and both games count", async () => {
    book = await openBook("classic_table_none", ["ann", "ben"]);
    const world = new ClassicWorld({ money: book.money, tables: "live", seeds: () => "lone-7" });
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await playing(world, [ann!, ben!]);
    await world.playOut(roomId, [ann!, ben!], () => ann!.table()!.table.turnId >= 3);
    ben!.leave(roomId);
    ann!.drop();
    await world.settle();

    await world.runUntil(() => world.live!.view(`${roomId}:m1`, null)?.phase.kind === "matchOver");
    await world.settle();

    const matchId = `${roomId}:m1`;
    expect(await matchRow(book, matchId)).toMatchObject({ burned: 2 * FEE, ended_normally: 1, ended: true });
    for (const userId of ["ann", "ben"]) expect(await balanceOf(book, userId)).toBe(START_COINS - FEE);
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 2 * FEE, out: 2 * FEE });
    expect((await resultsOf(book, matchId)).slice(0, 2).map((row) => row.outcome)).toEqual(["absent", "left"]);
  });

  it("the process dies in the middle of a live match: the next one returns the bank, burns the leaver's fee, and counts nothing", async () => {
    const people = ["ann", "ben", "cid", "dan"];
    book = await openBook("classic_table_crash", people);
    const world = new ClassicWorld({ money: book.money, tables: "live", seeds: () => "pg-crash-1" });
    const clients = await world.connectAll(people);
    const roomId = await playing(world, clients);
    await world.playOut(roomId, clients, () => clients[0]!.table()!.table.turnId >= 6);
    clients[3]!.leave(roomId);
    await world.settle();
    await world.playOut(roomId, clients.slice(0, 3), () => clients[0]!.table()!.table.turnId >= 15);

    // The process dies here: its rooms and tables are gone, and the next one reconciles.
    const reconciled = await reconcileClassic({ store: book.store, wallet: book.wallet, clock: () => book.now, isLive: () => false, log: (line) => book.logged.push(line) });

    expect(reconciled).toEqual({ refunded: 3, dropped: 0, abandoned: 1, paid: 0 });
    for (const userId of ["ann", "ben", "cid"]) expect(await balanceOf(book, userId)).toBe(START_COINS);
    expect(await balanceOf(book, "dan")).toBe(START_COINS - FEE);
    expect(await balancedBooks(book, roomId)).toEqual({ fees: 4 * FEE, out: 4 * FEE });
    expect(await matchRow(book, `${roomId}:m1`)).toMatchObject({ ended_normally: 0, ended: true });
    expect(await resultsOf(book, `${roomId}:m1`)).toEqual([]);
    for (const userId of people) expect(await statsRow(book, userId)).toBeUndefined();
  });
});
