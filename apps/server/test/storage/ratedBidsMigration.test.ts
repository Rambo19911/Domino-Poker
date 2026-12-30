import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, runMigrations } from "../../src/storage/migrations.js";
import { openPool } from "../../src/storage/pgPool.js";
import type { PlayerStatsStore } from "../../src/storage/PlayerStatsStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { buildMigrations } from "../../src/storage/schema.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { createTestSchema, describeIfPostgres } from "../cup/pgSchema.js";

const ID = "0048_rated_bids";
/** When the database began to count bids (0024). */
const BIDS_SINCE = 1000;

type Storage = PlayerStatsStore & { close(): Promise<void> };

/** A database as the release before left it. */
interface OldDatabase {
  readonly sql: (text: string) => Promise<unknown>;
  /** This release starts on it. */
  readonly start: () => Promise<Storage>;
  readonly drop: () => Promise<void>;
}

async function oldSqlite(): Promise<OldDatabase> {
  const folder = mkdtempSync(join(tmpdir(), "rated-bids-"));
  const filename = join(folder, "game.sqlite");
  const db = new DatabaseSync(filename);
  db.exec("CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  for (const { id, up } of buildMigrations("sqlite").filter((migration) => migration.id < ID)) {
    db.exec(up);
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?)").run(id, BIDS_SINCE);
  }
  return {
    sql: async (text) => db.exec(text),
    start: async () => new SqliteStorage({ filename }),
    drop: async () => {
      db.close();
      rmSync(folder, { recursive: true, force: true });
    }
  };
}

async function oldPostgres(): Promise<OldDatabase> {
  const schema = await createTestSchema("rated_bids");
  const pool = openPool({ connectionString: schema.url });
  await runMigrations(pool, { migrations: MIGRATIONS.filter((migration) => migration.id < ID), now: () => BIDS_SINCE });
  await pool.end();
  return { sql: (text) => schema.sql.query(text), start: () => PostgresStorage.open(schema.url), drop: () => schema.drop() };
}

/** What a round's end says of the four seats: their bids and what they took. */
type Round = readonly (readonly [bid: number, took: number])[];

/** A match the release before kept: its seats, its events, and for each account the row of the game, the bids and the outcome. */
function kept(
  matchId: string,
  seats: readonly (string | null)[],
  rounds: readonly Round[],
  { at = 5000, isRated = true, isOver = true, hasEvents = true } = {}
): string {
  const players = seats.map((userId, seatIndex) => ({ seatIndex, corePlayerId: String(seatIndex + 1), kind: userId === "bot" ? "bot" : "human", ...(userId === null || userId === "bot" ? {} : { userId }) }));
  const events = [
    { type: "BID_ACCEPTED", gameId: matchId, eventSeq: 0, playerId: "1", turnId: "t", bid: 7 },
    ...rounds.map((round, index) => ({ type: "ROUND_RESULT", gameId: matchId, eventSeq: 0, round: index + 1, playerResults: round.map(([bid, tricksWon], seat) => ({ playerId: String(seat + 1), bid, tricksWon })) })),
    { type: "GAME_OVER", gameId: matchId, eventSeq: 0 }
  ];
  const of = (userId: string, seat: number): string => {
    const bids = rounds.map((round) => round[seat]!).filter(([bid]) => bid >= 0);
    const met = bids.filter(([bid, took]) => bid === took).length;
    return [
      isRated ? `INSERT INTO match_user_outcomes VALUES ('${matchId}', '${userId}', 'win', ${at});` : "",
      isOver
        ? `INSERT INTO player_game_results (id, user_id, mode, placement, round_count, bid_met, bid_exceeded, bid_missed, completed_at)
           VALUES ('mp:${matchId}:${userId}', '${userId}', 'mp', 1, ${bids.length}, ${met}, 0, ${bids.length - met}, ${at});`
        : "",
      ...(isOver && at >= BIDS_SINCE
        ? bids.map(([bid, took]) => addedByTheReleaseBefore(userId, bid, bid === took))
        : [])
    ].join("\n");
  };
  return [
    `INSERT INTO matches (match_id, seed, number_of_rounds, players_json, started_at) VALUES ('${matchId}', 's', 7, '${JSON.stringify(players)}', 1);`,
    ...(hasEvents ? events : []).map((event, seq) => `INSERT INTO match_events VALUES ('${matchId}', ${seq + 1}, '${JSON.stringify(event)}');`),
    ...seats.map((userId, seat) => (userId === null || userId === "bot" ? "" : of(userId, seat)))
  ].join("\n");
}

const addedByTheReleaseBefore = (userId: string, bid: number, isMade: boolean): string =>
  `INSERT INTO player_bid_stats (user_id, mode, bid, played, made) VALUES ('${userId}', 'mp', ${bid}, 1, ${Number(isMade)})
   ON CONFLICT (user_id, mode, bid) DO UPDATE SET played = player_bid_stats.played + excluded.played, made = player_bid_stats.made + excluded.made;`;

function whatThereWas(): string {
  const people = ["ann", "bob", "cid", "dee"];
  return [
    ...people.map((id) => `INSERT INTO users (id, username, username_norm, password_hash, avatar, created_at, updated_at) VALUES ('${id}', '${id}', '${id}', 'h', 'avatar-01', 1, 1);`),
    // Ann sits third, and once she did not come to bid.
    kept("a:1", ["bob", "cid", "ann", "dee"], [[[1, 1], [0, 0], [3, 3], [2, 1]], [[1, 1], [0, 0], [3, 2], [2, 1]], [[1, 1], [0, 0], [-1, 0], [2, 1]]]),
    // Somebody of it has deleted their account since.
    kept("b", ["ann", null, "bob", "cid"], [[[3, 3], [1, 1], [4, 4], [0, 1]]]),
    kept("with bots", ["ann", "bot", "bot", "bot"], [[[3, 3], [1, 1], [1, 1], [1, 1]], [[5, 5], [1, 1], [1, 1], [1, 1]]], { isRated: false }),
    // Rated, but nobody came back: it has no row among the results, and its bids were never counted.
    kept("given up", ["ann", "bob", "cid", "dee"], [[[6, 6], [1, 1], [0, 0], [2, 2]]], { isOver: false }),
    kept("before bids", ["ann", "bob", "cid", "dee"], [[[3, 3], [1, 1], [0, 0], [2, 2]]], { at: BIDS_SINCE - 1 }),
    kept("events lost", ["ann", "bob", "cid", "dee"], [[[7, 7], [0, 0], [0, 0], [0, 0]]], { hasEvents: false }),
    `INSERT INTO player_bid_stats (user_id, mode, bid, played, made) VALUES ('ann', 'sp', 3, 9, 8);`
  ].join("\n");
}

for (const [name, open, suite] of [
  ["SQLite", oldSqlite, describe],
  ["PostgreSQL", oldPostgres, describeIfPostgres]
] as const) {
  suite(`the statistics of the games there were before ${ID}, on ${name}`, () => {
    let database: OldDatabase;
    let storage: Storage;

    beforeEach(async () => {
      database = await open();
      await database.sql(whatThereWas());
      storage = await database.start();
    });

    afterEach(async () => {
      await storage.close();
      await database.drop();
    });

    const bids = async (userId: string): Promise<readonly string[]> =>
      (await storage.getBidStats(userId)).map(({ mode, bid, played, made }) => `${mode} ${bid}: ${made}/${played}`).sort();
    const rated = async (userId: string): Promise<number> =>
      (await storage.getPlayerGameStats(userId)).reduce((sum, row) => sum + (row.rated ? row.games : 0), 0);

    it("count the bids of the rated games and no others", async () => {
      expect(await bids("ann")).toEqual(["mp 3: 2/3", "sp 3: 8/9"]);
      expect(await bids("bob")).toEqual(["mp 1: 3/3", "mp 4: 1/1"]);
      expect(await bids("cid")).toEqual(["mp 0: 3/4"]);
      expect(await bids("dee")).toEqual(["mp 2: 0/3"]);
    });

    it("count the rated games themselves, also those whose bids are not known", async () => {
      expect(await rated("ann")).toBe(4);
      expect(await storage.countMpFinishedSince("ann", 0, 9000), "played").toBe(5);
    });

    it("leave the sums of the release before as they were, and it goes on adding to them", async () => {
      await database.sql(addedByTheReleaseBefore("ann", 3, true));
      await database.sql(addedByTheReleaseBefore("ann", 2, true));
      expect(await bids("ann")).toEqual(["mp 3: 2/3", "sp 3: 8/9"]);

      await storage.recordGameResult({
        id: "mp:new:ann", userId: "ann", mode: "mp", placement: 1, roundCount: 1, bidMet: 1, bidExceeded: 0, bidMissed: 0, completedAt: 6000,
        rounds: [{ bid: 2, made: true }],
        rated: true
      });
      expect(await bids("ann")).toEqual(["mp 2: 1/1", "mp 3: 2/3", "sp 3: 8/9"]);
    });
  });
}
