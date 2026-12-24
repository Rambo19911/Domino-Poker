import { classic, parsePublicKey, publicAvatarKey } from "@domino-poker/shared";
import { afterEach, expect, it, vi } from "vitest";

import type { MatchRecord } from "../../src/classic/ClassicStore.js";
import { leaderboardSql, PostgresClassicStore } from "../../src/classic/PostgresClassicStore.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { openBook, type Book } from "./pgBook.js";
import { publicKeyOf } from "../cup/keys.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * The leaderboard and a person's statistics as `classic_user_stats` holds them
 * (0021; J21): rated games only on the leaderboard, after 10 of them, by win
 * rate, then more games, then the earlier last win.
 */

const MIN = classic.CLASSIC_LEADERBOARD_MIN_GAMES;

interface Seeded {
  readonly ratedGames: number;
  readonly ratedWins: number;
  /** When the last rated win was; needed if there was one. */
  readonly lastWinAt?: number;
  /** Games that were not rated, on top of the rated ones (all lost, so the row stays consistent). */
  readonly unrated?: number;
}

/** An account's Classic row as matches would have left it: every win a 1st place, every other game left. */
async function seed(book: Book, userId: string, row: Seeded, table: "classic_user_stats" | "fives_user_stats" = "classic_user_stats"): Promise<void> {
  const games = row.ratedGames + (row.unrated ?? 0);
  await book.schema.sql.query(
    `INSERT INTO ${table} (user_id, games, place1, left_games, rated_games, rated_wins, last_rated_win_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 1)`,
    [userId, games, row.ratedWins, games - row.ratedWins, row.ratedGames, row.ratedWins, row.ratedWins > 0 ? (row.lastWinAt ?? 1) : null]
  );
}

const names = (entries: readonly classic.ClassicLeaderboardEntry[]): string[] => entries.map((entry) => entry.displayName);

describeIfPostgres("Classic leaderboard and statistics (PostgreSQL)", () => {
  let book: Book;

  afterEach(async () => {
    await book.close();
  });

  it("ranks by win rate, then more games, then the earlier last win; 10 rated games to be on it (J21)", async () => {
    book = await openBook("classic_board_order", ["half", "half_more", "half_early", "third", "nine", "unrated", "zero", "never"]);
    await seed(book, "half", { ratedGames: 10, ratedWins: 5, lastWinAt: 500 });
    await seed(book, "half_more", { ratedGames: 20, ratedWins: 10, lastWinAt: 900 });
    await seed(book, "half_early", { ratedGames: 10, ratedWins: 5, lastWinAt: 100 });
    await seed(book, "third", { ratedGames: 12, ratedWins: 4, lastWinAt: 50 });
    await seed(book, "nine", { ratedGames: MIN - 1, ratedWins: MIN - 1, lastWinAt: 10 });
    await seed(book, "unrated", { ratedGames: 5, ratedWins: 5, lastWinAt: 10, unrated: 40 });
    await seed(book, "zero", { ratedGames: 30, ratedWins: 0 });

    const board = await book.store.leaderboard(classic.CLASSIC_LEADERBOARD_MAX, "classic");

    expect(names(board)).toEqual(["half_more", "half_early", "half", "third", "zero"]);
    expect(board.map((entry) => entry.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(board[0]).toEqual({ rank: 1, publicKey: expect.stringMatching(/^[0-9a-f]{32}$/u), displayName: "half_more", avatar: "avatar-01", games: 20, wins: 10, winRate: 0.5 });
    expect(board[3]).toMatchObject({ games: 12, wins: 4, winRate: 4 / 12 });
    expect(board[4]).toMatchObject({ games: 30, wins: 0, winRate: 0 });
    expect(classic.classicLeaderboardSchema.parse(board)).toEqual(board);
    expect(names(await book.store.leaderboard(2, "classic"))).toEqual(["half_more", "half_early"]);
  });

  it("a win rate that is the same fraction ties exactly: 1 of 3 and 4 of 12, then more games", async () => {
    book = await openBook("classic_board_fraction", ["a", "b"]);
    await seed(book, "a", { ratedGames: 12, ratedWins: 4, lastWinAt: 1 });
    await seed(book, "b", { ratedGames: 15, ratedWins: 5, lastWinAt: 2 });

    expect(names(await book.store.leaderboard(10, "classic"))).toEqual(["b", "a"]);
  });

  it("the same rate, games and last win: the order is still the same every time", async () => {
    book = await openBook("classic_board_stable", ["m", "k", "z"]);
    for (const id of ["m", "k", "z"]) await seed(book, id, { ratedGames: 10, ratedWins: 3, lastWinAt: 7 });

    expect(names(await book.store.leaderboard(10, "classic"))).toEqual(["k", "m", "z"]);
  });

  it("shows the name and the avatar a seat shows: an uploaded picture by the account's public key; a deleted account is gone", async () => {
    book = await openBook("classic_board_identity", ["pic", "gone"]);
    await book.schema.sql.query(`UPDATE users SET username = 'Pic Owner', avatar = 'custom', updated_at = 4242, public_key = $1 WHERE id = 'pic'`, [publicKeyOf("pic")]);
    await seed(book, "pic", { ratedGames: 10, ratedWins: 1, lastWinAt: 3 });
    await seed(book, "gone", { ratedGames: 10, ratedWins: 9, lastWinAt: 3 });
    expect(await book.storage.hardDeleteUser("gone")).toBe("deleted");

    expect(await book.store.leaderboard(10, "classic")).toEqual([{ rank: 1, publicKey: publicKeyOf("pic"), displayName: "Pic Owner", avatar: publicAvatarKey(publicKeyOf("pic"), "custom", 4242), games: 10, wins: 1, winRate: 0.1 }]);
    expect(await book.store.stats("gone", "classic")).toBeUndefined();
  });

  it("All Fives has a leaderboard and statistics of its own, by the same rules", async () => {
    book = await openBook("classic_board_fives", ["ann", "ben", "cid"]);
    await seed(book, "ann", { ratedGames: 20, ratedWins: 19, lastWinAt: 1 });
    await seed(book, "ann", { ratedGames: 10, ratedWins: 2, lastWinAt: 1, unrated: 3 }, "fives_user_stats");
    await seed(book, "ben", { ratedGames: 10, ratedWins: 5, lastWinAt: 1 }, "fives_user_stats");
    await seed(book, "cid", { ratedGames: MIN - 1, ratedWins: 9, lastWinAt: 1 }, "fives_user_stats");

    expect(names(await book.store.leaderboard(10, "classic"))).toEqual(["ann"]);
    expect(names(await book.store.leaderboard(10, "fives"))).toEqual(["ben", "ann"]);
    expect(names(await book.store.leaderboard(1, "fives"))).toEqual(["ben"]);
    expect(await book.store.stats("ann", "classic")).toMatchObject({ games: 20, wins: 19 });
    expect(await book.store.stats("ann", "fives")).toMatchObject({ games: 13, wins: 2, rated: { games: 10, wins: 2 } });
    expect(await book.store.stats("ben", "classic")).toMatchObject({ games: 0 });
    expect(await book.store.stats("nobody", "fives")).toBeUndefined();
  });

  it("shows what a leader wears, by the one function every list asks", async () => {
    book = await openBook("classic_board_looks", ["ann", "ben"]);
    await seed(book, "ann", { ratedGames: 10, ratedWins: 5, lastWinAt: 1 });
    await seed(book, "ben", { ratedGames: 10, ratedWins: 1, lastWinAt: 1 });
    const asked: (readonly string[])[] = [];
    const store = PostgresClassicStore.open(book.schema.url, async (userIds) => {
      asked.push(userIds);
      return new Map([["ann", { frame: "frame.brushed-steel" }]]);
    });
    try {
      const board = await store.leaderboard(10, "classic");
      expect(board.map((entry) => entry.loadout)).toEqual([{ frame: "frame.brushed-steel" }, undefined]);
      expect(asked).toEqual([["ann", "ben"]]);
      expect(classic.classicLeaderboardSchema.parse(board)).toEqual(board);
    } finally {
      await store.close();
    }
  });

  it("a rated match that ends is on the leaderboard at once: the four reach 10 rated games with it", async () => {
    book = await openBook("classic_board_live", ["ann", "ben", "cid", "dan"]);
    for (const id of ["ann", "ben", "cid", "dan"]) await seed(book, id, { ratedGames: MIN - 1, ratedWins: 0 });
    expect(await book.store.leaderboard(10, "classic")).toEqual([]);
    const matchId = "room:m1";
    await book.money.begin({ matchId, roomId: "room", rules: "classic", seed: "s", target: 50, fee: 0, pot: 0, entryIds: [] });
    book.now = 77_000;

    await book.money.settle({ matchId, paid: [], forfeited: [], payouts: [], burned: 0, record: ratedRecord() });

    const board = await book.store.leaderboard(10, "classic");
    // The account was made without a key: the board gave it one.
    const [ben] = (await book.schema.sql.query<{ public_key: string }>(`SELECT public_key FROM users WHERE id = 'ben'`)).rows;
    expect(parsePublicKey(ben!.public_key)).not.toBeNull();
    expect(board[0]).toEqual({ rank: 1, publicKey: ben!.public_key, displayName: "ben", avatar: "avatar-01", games: MIN, wins: 1, winRate: 1 / MIN });
    expect(names(board).slice(1).sort()).toEqual(["ann", "cid", "dan"]);
  });

  it("a person's statistics: every game, rated or not; wins are 1st places; an account with no game has zeros; no account, none", async () => {
    book = await openBook("classic_stats", ["ann", "new"]);
    await book.schema.sql.query(
      `INSERT INTO classic_user_stats (user_id, games, place1, place2, place3, place4, left_games, points, rounds_won, rated_games, rated_wins, last_rated_win_at, updated_at)
       VALUES ('ann', 8, 2, 1, 3, 1, 1, 310, 9, 4, 1, 5, 5)`
    );

    expect(await book.store.stats("ann", "classic")).toEqual({ games: 8, wins: 2, winRate: 0.25, points: 310, roundsWon: 9, places: [2, 1, 3, 1], rated: { games: 4, wins: 1 } });
    expect(await book.store.stats("new", "classic")).toEqual({ games: 0, wins: 0, winRate: 0, points: 0, roundsWon: 0, places: [0, 0, 0, 0], rated: { games: 0, wins: 0 } });
    expect(await book.store.stats("nobody", "classic")).toBeUndefined();
    expect(classic.classicStatsSchema.parse(await book.store.stats("ann", "classic"))).toBeDefined();
  });

  it("10 000 accounts: the leaderboard query plan and its time", async () => {
    book = await openBook("classic_board_10k", []);
    await book.schema.sql.query(
      `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at)
       SELECT 'u' || n, 'player' || n, 'player' || n, 'x', 'avatar-01', 1, 1 FROM generate_series(1, 10000) AS n`
    );
    // Every account played; about three in four have the 10 rated games, with win rates spread over 0..1.
    await book.schema.sql.query(
      `INSERT INTO classic_user_stats (user_id, games, place1, left_games, rated_games, rated_wins, last_rated_win_at, updated_at)
       SELECT 'u' || n, g, w, g - w, g, w, CASE WHEN w > 0 THEN n END, 1
       FROM (SELECT n, 1 + (n * 7919) % 40 AS g FROM generate_series(1, 10000) AS n) AS played,
            LATERAL (SELECT (n * 104729) % (g + 1) AS w) AS won`
    );
    await book.schema.sql.query(`ANALYZE classic_user_stats`);
    await book.schema.sql.query(`ANALYZE users`);

    const plan = await book.schema.sql.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${leaderboardSql("classic")}`, [MIN, classic.CLASSIC_LEADERBOARD_MAX]);
    const lines = plan.rows.map((row) => row["QUERY PLAN"]);
    const runs: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const started = performance.now();
      await book.store.leaderboard(classic.CLASSIC_LEADERBOARD_MAX, "classic");
      runs.push(performance.now() - started);
    }
    runs.sort((a, b) => a - b);
    console.log(`[classic leaderboard, 10 000 accounts]\n${lines.join("\n")}\nround trip ms: median ${runs[10]!.toFixed(2)}, max ${runs[19]!.toFixed(2)}`);

    const board = await book.store.leaderboard(classic.CLASSIC_LEADERBOARD_MAX, "classic");
    expect(board).toHaveLength(classic.CLASSIC_LEADERBOARD_MAX);
    expect(classic.classicLeaderboardSchema.parse(board)).toEqual(board);
    const execution = Number(/Execution Time: ([\d.]+) ms/u.exec(lines.join("\n"))![1]);
    expect(execution, "the database answers well inside a request's budget").toBeLessThan(100);
  });
});

/** Four registered accounts; ben wins, nobody leaves. */
function ratedRecord(): MatchRecord {
  return {
    moves: [],
    rated: true,
    seats: [
      { seat: 0, player: "human", userId: "ann", place: 2, points: 31, roundsWon: 2, outcome: "finished", payout: 0 },
      { seat: 1, player: "human", userId: "ben", place: 1, points: 52, roundsWon: 3, outcome: "finished", payout: 0 },
      { seat: 2, player: "human", userId: "cid", place: 3, points: 9, roundsWon: 1, outcome: "finished", payout: 0 },
      { seat: 3, player: "human", userId: "dan", place: 4, points: 0, roundsWon: 0, outcome: "finished", payout: 0 }
    ]
  };
}
