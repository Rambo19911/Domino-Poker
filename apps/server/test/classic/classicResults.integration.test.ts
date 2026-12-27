import { NO_FACTS } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import type { MatchBegin, MatchRecord } from "../../src/classic/ClassicStore.js";
import { earnedTrophies } from "../../src/profile/trophies.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { matchRow, movesOf, openBook, resultsOf, statsRow, type Book } from "./pgBook.js";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * A finished match's results and its people's statistics on the real rows
 * (migration 0021; decisions 6, 7; J21): written with the match's end in one
 * transaction, once, and only for a match that ended at its table.
 */

const ROOM = "9a1c-room";
const MOVES = [{ type: "TIMEOUT", seat: 1, turnId: 2 }, { type: "NEXT_ROUND" }] as const;

function record(rated: boolean): MatchRecord {
  return {
    moves: MOVES,
    rated,
    seats: [
      { seat: 0, player: "human", userId: "ann", place: 2, points: 31, roundsWon: 2, outcome: "finished", payout: 0 },
      { seat: 1, player: "human", userId: "ben", place: 1, points: 52, roundsWon: 3, outcome: "finished", payout: 0 },
      { seat: 2, player: rated ? "human" : "bot", ...(rated ? { userId: "cid", outcome: "left", payout: 0 } : {}), place: 3, points: 9, roundsWon: 1 } as MatchRecord["seats"][number],
      { seat: 3, player: rated ? "human" : "guest", ...(rated ? { userId: "dan", payout: 0 } : {}), outcome: "absent", place: 4, points: 0, roundsWon: 0 } as MatchRecord["seats"][number]
    ]
  };
}

async function begin(book: Book, matchId: string, game: Pick<MatchBegin, "rules"> = { rules: "classic" }): Promise<void> {
  await book.money.begin({ matchId, roomId: ROOM, seed: "s", target: 50, fee: 0, pot: 0, entryIds: [], ...game });
}

const settlement = (matchId: string, rated: boolean) => ({ matchId, paid: [], forfeited: [], payouts: [], burned: 0, record: record(rated) });

/** All that Classic's results tell of an account: its row, what it is told itself, the leaderboard, and its profile with the trophies. */
async function classicOf(book: Book, userId: string): Promise<unknown> {
  const profile = await book.storage.getProfileOf(userId);
  return { row: await statsRow(book, userId), stats: await book.store.stats(userId, "classic"), board: await book.store.leaderboard(10, "classic"), profile, trophies: earnedTrophies({ ...profile!, bought: [], weeklyTaskClaims: [], ...NO_FACTS }) };
}

describeIfPostgres("Classic results and statistics (PostgreSQL)", () => {
  let book: Book;

  afterEach(async () => {
    await book.close();
  });

  it("a match that ended at its table: its moves, a row per seat, each account's game, written once", async () => {
    book = await openBook("classic_results_once", ["ann", "ben"]);
    const matchId = `${ROOM}:m1`;
    await begin(book, matchId);

    await book.money.settle(settlement(matchId, false));
    await book.money.settle(settlement(matchId, false));

    expect(await movesOf(book, matchId)).toEqual(MOVES);
    expect(await resultsOf(book, matchId)).toEqual([
      { seat: 0, player: "human", user_id: "ann", place: 2, points: 31, rounds_won: 2, outcome: "finished", payout: 0 },
      { seat: 1, player: "human", user_id: "ben", place: 1, points: 52, rounds_won: 3, outcome: "finished", payout: 0 },
      { seat: 2, player: "bot", user_id: null, place: 3, points: 9, rounds_won: 1, outcome: "finished", payout: 0 },
      { seat: 3, player: "guest", user_id: null, place: 4, points: 0, rounds_won: 0, outcome: "absent", payout: 0 }
    ]);
    expect(await statsRow(book, "ben")).toEqual({
      games: 1, place1: 1, place2: 0, place3: 0, place4: 0, left_games: 0, points: 52, rounds_won: 3, rated_games: 0, rated_wins: 0, last_rated_win_at: null
    });
    expect(await statsRow(book, "ann")).toMatchObject({ games: 1, place2: 1, points: 31 });
    expect(await matchRow(book, matchId)).toMatchObject({ ended_normally: 1 });
  });

  it("a rated match counts for the leaderboard; games add up across matches; a leaver's game is a game left", async () => {
    book = await openBook("classic_results_rated", ["ann", "ben", "cid", "dan"]);
    book.now = 5_000;
    await begin(book, `${ROOM}:m1`);
    await book.money.settle(settlement(`${ROOM}:m1`, true));
    book.now = 9_000;
    await begin(book, `${ROOM}:m2`);
    await book.money.settle(settlement(`${ROOM}:m2`, true));

    expect(await statsRow(book, "ben")).toEqual({
      games: 2, place1: 2, place2: 0, place3: 0, place4: 0, left_games: 0, points: 104, rounds_won: 6, rated_games: 2, rated_wins: 2, last_rated_win_at: 9_000
    });
    expect(await statsRow(book, "cid")).toMatchObject({ games: 2, left_games: 2, place3: 0, points: 0, rated_games: 2, rated_wins: 0, last_rated_win_at: null });
    expect(await statsRow(book, "dan")).toMatchObject({ games: 2, place4: 2, rated_games: 2 });
  });

  it("a finished All Fives match moves no number of Classic's statistics, leaderboard, profile or trophy", async () => {
    book = await openBook("classic_results_fives", ["ann", "ben", "cid", "dan"]);
    // One rated win more would give ben Classic's trophy, and one rated game more would put ann on the leaderboard.
    await book.schema.sql.query(
      `INSERT INTO classic_user_stats (user_id, games, place1, left_games, rated_games, rated_wins, last_rated_win_at, updated_at)
       VALUES ('ben', 24, 24, 0, 24, 24, 5, 5), ('ann', 9, 0, 9, 9, 0, NULL, 5)`
    );
    const people = ["ann", "ben", "cid", "dan"];
    const before = await Promise.all(people.map((id) => classicOf(book, id)));
    book.now = 7_000;
    await begin(book, `${ROOM}:m1`, { rules: "fives" });

    await book.money.settle(settlement(`${ROOM}:m1`, true));
    await book.money.settle(settlement(`${ROOM}:m1`, true));

    expect(await Promise.all(people.map((id) => classicOf(book, id)))).toEqual(before);
    expect(await statsRow(book, "ben", "fives_user_stats")).toEqual({
      games: 1, place1: 1, place2: 0, place3: 0, place4: 0, left_games: 0, points: 52, rounds_won: 3, rated_games: 1, rated_wins: 1, last_rated_win_at: 7_000
    });
    expect(await statsRow(book, "cid", "fives_user_stats")).toMatchObject({ games: 1, left_games: 1, rated_games: 1, rated_wins: 0 });
    expect(await resultsOf(book, `${ROOM}:m1`)).toHaveLength(4);
    // A Classic match of the same people counts for Classic alone.
    await begin(book, `${ROOM}:m2`);
    await book.money.settle(settlement(`${ROOM}:m2`, true));
    expect(await statsRow(book, "ben")).toMatchObject({ games: 25, rated_wins: 25 });
    expect(await statsRow(book, "ben", "fives_user_stats")).toMatchObject({ games: 1, rated_wins: 1 });
  });

  it("a finished All Fives match is a finished game of the day, as every game is", async () => {
    book = await openBook("classic_results_fives_day", ["ann"]);
    await begin(book, `${ROOM}:m1`, { rules: "fives" });
    await book.money.settle(settlement(`${ROOM}:m1`, false));

    expect(await book.storage.countFinishedGames("ann", 0, book.now + 1)).toBe(1);
  });

  it("a deleted account takes its All Fives statistics along, and its seat in the match keeps no account", async () => {
    book = await openBook("classic_results_fives_gone", ["ann", "ben"]);
    await begin(book, `${ROOM}:m1`, { rules: "fives" });
    await book.money.settle(settlement(`${ROOM}:m1`, false));

    expect(await book.storage.hardDeleteUser("ben")).toBe("deleted");

    expect(await statsRow(book, "ben", "fives_user_stats")).toBeUndefined();
    expect(await statsRow(book, "ann", "fives_user_stats")).toMatchObject({ games: 1 });
    expect((await resultsOf(book, `${ROOM}:m1`)).map((row) => row.user_id)).toEqual(["ann", null, null, null]);
  });

  it("an account deleted before the match ended: the match still settles, its seat's row keeps no account and nobody gets its statistics", async () => {
    book = await openBook("classic_results_deleted", ["ann"]);
    const matchId = `${ROOM}:m1`;
    await begin(book, matchId);

    await book.money.settle(settlement(matchId, false));

    expect(await matchRow(book, matchId)).toMatchObject({ ended_normally: 1, ended: true });
    expect((await resultsOf(book, matchId)).map((row) => row.user_id)).toEqual(["ann", null, null, null]);
    expect(await statsRow(book, "ben")).toBeUndefined();
    expect(await statsRow(book, "ann")).toMatchObject({ games: 1 });
  });

  it("a match cancelled or cut short by a restart is never counted (J21), and a settle with no record writes no results", async () => {
    book = await openBook("classic_results_never", ["ann", "ben"]);
    await begin(book, `${ROOM}:m1`);
    await book.money.cancel({ matchId: `${ROOM}:m1`, forfeited: [], burned: 0 });
    await book.money.settle(settlement(`${ROOM}:m1`, false));
    await begin(book, `${ROOM}:m2`);
    await book.store.abandonMatch(`${ROOM}:m2`, book.now);
    await book.money.settle(settlement(`${ROOM}:m2`, false));
    await begin(book, `${ROOM}:m3`);
    await book.money.settle({ matchId: `${ROOM}:m3`, paid: [], forfeited: [], payouts: [], burned: 0 });

    for (const n of [1, 2, 3]) expect(await resultsOf(book, `${ROOM}:m${n}`), `m${n}`).toEqual([]);
    expect(await statsRow(book, "ann")).toBeUndefined();
    expect(await movesOf(book, `${ROOM}:m3`)).toEqual([]);
    expect(await matchRow(book, `${ROOM}:m3`)).toMatchObject({ ended_normally: 1 });
  });
});
