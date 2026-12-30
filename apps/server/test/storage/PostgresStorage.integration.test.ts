import { Client, Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { MIGRATIONS, runMigrations } from "../../src/storage/migrations.js";

const postgresUrl = process.env.TEST_POSTGRES_DATABASE_URL?.trim();
const describeIfPostgres = postgresUrl ? describe : describe.skip;

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll("\"", "\"\"")}"`;
}

function withSearchPath(connectionString: string, schemaName: string): string {
  const url = new URL(connectionString);
  url.searchParams.set("options", `-c search_path=${schemaName}`);
  return url.toString();
}

function gameOver(gameId: string) {
  return { type: "GAME_OVER" as const, gameId, eventSeq: 2, winnerPlayerId: "1" };
}

describeIfPostgres("PostgresStorage integration", () => {
  let client: Client;
  let storage: PostgresStorage;
  let schemaName: string;

  beforeEach(async () => {
    schemaName = `domino_poker_test_${process.pid}_${Date.now()}`;
    client = new Client({ connectionString: postgresUrl });
    await client.connect();
    await client.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);
    storage = await PostgresStorage.open(withSearchPath(postgresUrl!, schemaName));
  });

  afterEach(async () => {
    if (storage) {
      await storage.close();
    }
    if (client) {
      await client.query(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`);
      await client.end();
    }
  });

  it("round-trips matches, events, stats, and chat through a real PostgreSQL database", async () => {
    await storage.saveMatchStarted({
      matchId: "room-1",
      seed: "seed-abc",
      numberOfRounds: 7,
      players: [
        { seatIndex: 0, corePlayerId: "1", kind: "human", displayId: "#p1" },
        { seatIndex: 1, corePlayerId: "2", kind: "bot" }
      ],
      startedAt: 1000
    });
    await storage.appendMatchEvent("room-1", {
      seq: 1,
      event: { type: "TURN_STARTED", gameId: "room-1", eventSeq: 1, turn: {} as never }
    });
    await storage.appendMatchEvent("room-1", { seq: 2, event: gameOver("room-1") });
    await storage.appendMatchEvent("room-1", { seq: 2, event: gameOver("room-1") });

    const unfinished = await storage.loadUnfinishedMatch("room-1");
    expect(unfinished?.match.seed).toBe("seed-abc");
    expect(unfinished?.events.map((entry) => entry.seq)).toEqual([1, 2]);

    await storage.saveMatchFinished({
      matchId: "room-1",
      winnerPlayerId: "1",
      finishedAt: 5000
    });
    expect(await storage.loadUnfinishedMatch("room-1")).toBeUndefined();
    expect((await storage.listRecentMatches(10))[0]).toMatchObject({
      matchId: "room-1",
      finishedAt: 5000,
      winnerPlayerId: "1",
      eventCount: 2
    });

    await storage.incrementPlayerStats({
      playerId: "#p1",
      gamesPlayedDelta: 1,
      gamesWonDelta: 0,
      updatedAt: 100
    });
    await storage.incrementPlayerStats({
      playerId: "#p1",
      gamesPlayedDelta: 1,
      gamesWonDelta: 1,
      updatedAt: 200
    });
    expect(await storage.getPlayerStats("#p1")).toEqual({
      playerId: "#p1",
      gamesPlayed: 2,
      gamesWon: 1,
      updatedAt: 200
    });

    await storage.appendChatMessage({
      id: "chat-1",
      authorDisplayId: "#p1",
      text: "hello",
      serverNow: 100
    });
    await storage.appendChatMessage({
      id: "chat-1",
      authorDisplayId: "#p1",
      text: "duplicate ignored",
      serverNow: 200
    });
    expect(await storage.loadRecentChatMessages(10)).toEqual([
      { id: "chat-1", authorDisplayId: "#p1", text: "hello", serverNow: 100 }
    ]);

    const acquired = await storage.acquireRoomLease({
      roomId: "room-1",
      ownerInstanceId: "instance-a",
      now: 1000,
      ttlMs: 5000
    });
    expect(acquired).toMatchObject({
      roomId: "room-1",
      ownerInstanceId: "instance-a",
      expiresAt: 6000
    });
    await expect(
      storage.acquireRoomLease({
        roomId: "room-1",
        ownerInstanceId: "instance-b",
        now: 2000,
        ttlMs: 5000
      })
    ).resolves.toBeUndefined();
    await expect(
      storage.renewRoomLease({
        roomId: "room-1",
        ownerInstanceId: "instance-a",
        now: 3000,
        ttlMs: 5000
      })
    ).resolves.toMatchObject({ expiresAt: 8000, updatedAt: 3000 });
    await expect(storage.releaseRoomLease("room-1", "instance-b")).resolves.toBe(false);
    await expect(storage.releaseRoomLease("room-1", "instance-a")).resolves.toBe(true);
    await expect(storage.getRoomLease("room-1")).resolves.toBeUndefined();
  });

  it("records every baseline migration and re-running migrations is idempotent", async () => {
    const table = `${quoteIdentifier(schemaName)}.schema_migrations`;
    const recorded = await client.query<{ readonly id: string }>(
      `SELECT id FROM ${table} ORDER BY id`
    );
    // Atvēršana piemēro VISAS migrācijas (0001..0005) un ieraksta tās schema_migrations.
    expect(recorded.rows.map((row) => row.id)).toEqual(MIGRATIONS.map((migration) => migration.id));

    const pool = new Pool({ connectionString: withSearchPath(postgresUrl!, schemaName) });
    try {
      await expect(runMigrations(pool)).resolves.toEqual([]);
    } finally {
      await pool.end();
    }

    const after = await client.query<{ readonly count: string }>(
      `SELECT count(*) AS count FROM ${table}`
    );
    expect(Number(after.rows[0]?.count)).toBe(MIGRATIONS.length);
  });

  it("keeps the stored looks when their migration runs a second time", async () => {
    await storage.createUser({ id: "u1", username: "u1", usernameNorm: "u1", passwordHash: "x", avatar: "default", createdAt: 1, updatedAt: 1 });
    await storage.putLoadout("u1", { frame: "frame.gold-casino" }, 1);
    await client.query(`DELETE FROM ${quoteIdentifier(schemaName)}.schema_migrations WHERE id = '0023_user_loadout'`);

    const pool = new Pool({ connectionString: withSearchPath(postgresUrl!, schemaName) });
    try {
      await expect(runMigrations(pool)).resolves.toEqual(["0023_user_loadout"]);
    } finally {
      await pool.end();
    }
    expect(await storage.getLoadout("u1")).toEqual({ frame: "frame.gold-casino" });
  });

  it("reports DB health, pool stats, fanout backlog, and table sizes", async () => {
    const empty = await storage.healthCheck();
    expect(empty.ok).toBe(true);
    expect(empty.latencyMs).toBeGreaterThanOrEqual(0);
    expect(empty.pool.waiting).toBe(0);
    expect(empty.fanout.rows).toBe(0);
    expect(empty.fanout.oldestAgeMs).toBe(0);
    expect(empty.tables).toHaveProperty("server_event_fanout");
    expect(empty.tables).toHaveProperty("matches");
    expect(empty.tables["server_event_fanout"]?.bytes).toBeGreaterThanOrEqual(0);

    await client.query(
      `INSERT INTO ${quoteIdentifier(schemaName)}.server_event_fanout
         (event_id, origin_instance_id, message_json, created_at)
       VALUES ($1, $2, $3::jsonb, $4)`,
      ["evt-1", "instance-x", JSON.stringify({ kind: "broadcast" }), 100]
    );

    const withBacklog = await storage.healthCheck();
    expect(withBacklog.fanout.rows).toBe(1);
    expect(withBacklog.fanout.oldestAgeMs).toBeGreaterThan(0);
  });

  it("keeps player stat increments atomic under concurrent PostgreSQL writes", async () => {
    await Promise.all(
      Array.from({ length: 25 }, (_, index) =>
        storage.incrementPlayerStats({
          playerId: "#p1",
          gamesPlayedDelta: 1,
          gamesWonDelta: index % 5 === 0 ? 1 : 0,
          updatedAt: 1000 + index
        })
      )
    );

    expect(await storage.getPlayerStats("#p1")).toEqual({
      playerId: "#p1",
      gamesPlayed: 25,
      gamesWon: 5,
      updatedAt: 1024
    });
  });

  it("serializes competing room lease owners in PostgreSQL", async () => {
    const results = await Promise.all([
      storage.acquireRoomLease({
        roomId: "room-lease",
        ownerInstanceId: "instance-a",
        now: 1000,
        ttlMs: 5000
      }),
      storage.acquireRoomLease({
        roomId: "room-lease",
        ownerInstanceId: "instance-b",
        now: 1000,
        ttlMs: 5000
      })
    ]);

    const winners = results.filter(Boolean);
    expect(winners).toHaveLength(1);
    expect(winners[0]?.ownerInstanceId).toMatch(/^instance-[ab]$/);

    const firstOwner = winners[0]?.ownerInstanceId;
    const secondOwner = firstOwner === "instance-a" ? "instance-b" : "instance-a";
    await expect(
      storage.acquireRoomLease({
        roomId: "room-lease",
        ownerInstanceId: secondOwner,
        now: 2000,
        ttlMs: 5000
      })
    ).resolves.toBeUndefined();
    await expect(
      storage.acquireRoomLease({
        roomId: "room-lease",
        ownerInstanceId: secondOwner,
        now: 6001,
        ttlMs: 5000
      })
    ).resolves.toMatchObject({
      roomId: "room-lease",
      ownerInstanceId: secondOwner,
      expiresAt: 11001
    });
  });

  it("round-trips durable sessions through PostgreSQL", async () => {
    await expect(
      storage.createSessionIfAbsent({
        playerId: "client-A",
        reconnectToken: "token-1",
        displayIds: ["#12345", "#54321"],
        createdAt: 1000,
        updatedAt: 1000
      })
    ).resolves.toBe("#12345");
    await expect(storage.getSession("client-A")).resolves.toEqual({
      playerId: "client-A",
      reconnectToken: "token-1",
      displayId: "#12345",
      updatedAt: 1000
    });
    const others = { reconnectToken: "token-2", displayIds: ["#12345", "#12345", "#777777", "#54321"], createdAt: 1000, updatedAt: 1000 };
    // The first that is free, and one for each when several ask for the same at once: whoever comes too late has nothing yet.
    const given = await Promise.all(["client-B", "client-C", "client-D"].map((playerId) => storage.createSessionIfAbsent({ ...others, playerId })));
    expect(given.filter((displayId) => displayId === "#777777")).toHaveLength(1);
    await expect(storage.createSessionIfAbsent({ ...others, playerId: "client-A" })).resolves.toBeUndefined();
    await expect(storage.getSession("client-A")).resolves.toMatchObject({ reconnectToken: "token-1", displayId: "#12345" });

    await storage.deleteSession("client-A");
    await expect(storage.getSession("client-A")).resolves.toBeUndefined();
  });

  it("ranks the leaderboard identically to SQLite (parity) through PostgreSQL", async () => {
    const mkUser = (id: string) => ({
      id,
      username: id,
      usernameNorm: id,
      passwordHash: "scrypt$16384$8$1$AA==$AA==",
      avatar: "avatar-01",
      createdAt: 1000,
      updatedAt: 1000
    });
    const seed = async (id: string, wins: number, losses: number) => {
      await storage.createUser(mkUser(id));
      let match = 0;
      for (let i = 0; i < wins; i += 1, match += 1) {
        await storage.recordUserMatchOutcome(`${id}-m${match}`, id, "win", 2000 + match);
      }
      for (let i = 0; i < losses; i += 1, match += 1) {
        await storage.recordUserMatchOutcome(`${id}-m${match}`, id, "lose", 2000 + match);
      }
    };

    await seed("carol", 9, 1); // 0.90
    await seed("alice", 8, 2); // 0.80
    await seed("bob", 6, 4); //   0.60
    await seed("rookie", 5, 0); // 1.0 but only 5 games

    const board = await storage.getLeaderboard(100, 10);
    expect(board.map((e) => [e.rank, e.userId])).toEqual([
      [1, "carol"],
      [2, "alice"],
      [3, "bob"]
    ]);
    expect(board[0]?.winRate).toBeCloseTo(0.9, 6);
    expect(board[0]).toMatchObject({ gamesPlayed: 10, wins: 9, losses: 1, language: "en" });

    expect(await storage.getUserRank("rookie", 10)).toBeNull();
    expect(await storage.getUserRank("bob", 10)).toMatchObject({ rank: 3, userId: "bob" });
    expect(await storage.getRankedSnapshot(10)).toEqual([
      { userId: "carol", rank: 1 },
      { userId: "alice", rank: 2 },
      { userId: "bob", rank: 3 }
    ]);

    // An uploaded picture is given by its public key and version, in the list and in the player's own row.
    await storage.setUserAvatar({ userId: "carol", contentType: "image/webp", bytes: new Uint8Array([1]), updatedAt: 4242 });
    const picture = `custom:${(await storage.getUserById("carol"))!.publicKey}:4242`;
    expect((await storage.getLeaderboard(100, 10)).map((e) => e.avatar)).toEqual([picture, "avatar-01", "avatar-01"]);
    expect(await storage.getUserRank("carol", 10)).toMatchObject({ avatar: picture });

    await storage.setUserLanguage("carol", "lv", 9000);
    expect(await storage.getUserLanguage("carol")).toBe("lv");
    expect((await storage.getLeaderboard(100, 10))[0]?.language).toBe("lv");
  });
});
