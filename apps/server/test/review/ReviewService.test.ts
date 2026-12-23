import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { legalMoves } from "@domino-poker/core/multiplayer";
import { Client } from "pg";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ReviewService } from "../../src/review/ReviewService.js";
import { openStorage } from "../../src/storage/index.js";
import type { ReviewStore } from "../../src/storage/ReviewStore.js";
import type { StoragePort } from "../../src/storage/StoragePort.js";
import { FOUR } from "../cup/tableWorld.js";
import { owning } from "../lightning/wholeGames.js";
import { hiddenFrom, NAMES, persist, playGame, SECRETS, tilesIn, type PlayedGame } from "./reviewGame.js";

type Storage = StoragePort & ReviewStore;

/** A database two servers can open at once, and the SQL to spoil a row with. */
interface Database {
  readonly open: () => Promise<Storage>;
  readonly run: (sql: string) => Promise<void>;
  readonly drop: () => Promise<void>;
}

async function sqlite(): Promise<Database> {
  const { DatabaseSync } = await import("node:sqlite");
  const file = join(tmpdir(), `review-${randomUUID()}.sqlite`);
  return {
    open: async () => (await openStorage(file)) as Storage,
    run: async (sql) => {
      const db = new DatabaseSync(file);
      db.exec(sql);
      db.close();
    },
    drop: async () => ["", "-wal", "-shm"].forEach((part) => rmSync(file + part, { force: true }))
  };
}

const postgresUrl = process.env.TEST_POSTGRES_DATABASE_URL?.trim();

async function postgres(): Promise<Database> {
  const schema = `review_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: postgresUrl });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.query(`SET search_path TO ${schema}`);
  const url = new URL(postgresUrl!);
  url.searchParams.set("options", `-c search_path=${schema}`);
  return {
    open: async () => (await openStorage(url.toString())) as Storage,
    run: async (sql) => void (await admin.query(sql)),
    drop: async () => {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  };
}

let game: PlayedGame;
let plain: PlayedGame;
beforeAll(async () => {
  game = await playGame(3, owning("ann", "ben"));
  plain = await playGame(1);
}, 30_000);

describe.each([["SQLite", sqlite], ...(postgresUrl ? [["PostgreSQL", postgres] as const] : [])] as const)("the review of a multiplayer game, in %s", (_name, make) => {
  let database: Database;
  let storage: Storage;
  let logged: string[];
  let reviews: ReviewService;

  beforeEach(async () => {
    database = await make();
    storage = await database.open();
    logged = [];
    reviews = service(storage);
  });

  afterEach(async () => {
    await storage.close();
    await database.drop();
  });

  const service = (store: ReviewStore, waitMs = 3_000) => new ReviewService({ store, waitMs, log: (line) => logged.push(line) });
  const room = () => game.match.matchId;

  it("tells each player every tile they chose, with what they knew then, as soon as the game is over", async () => {
    persist(storage, game);
    for (const [seat, who] of FOUR.entries()) {
      const review = (await reviews.review(room(), who))!;
      expect(review).toMatchObject({ matchId: room(), rounds: 3, seat, names: Object.values(NAMES) });
      expect(review.decisions).toEqual(
        game.chosen[seat]!.map((state, nth) => {
          const { coreState, lightning } = state;
          const { hand } = coreState.players[seat]!;
          const legal = legalMoves(state, String(seat + 1));
          const { played } = review.decisions[nth]!;
          expect(legal).toContainEqual(played);
          return {
            round: coreState.currentRound,
            trick: coreState.completedTricks.length + 1,
            hand,
            table: [...coreState.completedTricks.flat(), ...coreState.currentTrick].map(({ playerIndex, ...play }) => ({ seat: playerIndex, ...play })),
            bids: coreState.players.map(({ bid }) => bid),
            tricksWon: coreState.players.map(({ tricksWon }) => tricksWon),
            revealed: lightning!.revealed,
            legal,
            played
          };
        })
      );
    }
    const seen = (await reviews.review(room(), "ann"))!.decisions.filter(({ revealed }) => revealed.length > 0);
    expect(seen.length).toBeGreaterThan(0);
    // `cid` left as the second round began, and `dan` never moved.
    expect(game.chosen.map((moves) => moves.length)).toEqual([21, 21, 7, 0]);
  });

  it("holds no tile the player could not know, no seed, and nothing that tells who anybody is but the names", async () => {
    persist(storage, game);
    for (const [seat, who] of FOUR.entries()) {
      const review = (await reviews.review(room(), who))!;
      const text = JSON.stringify(review);
      expect(SECRETS.filter((secret) => text.includes(secret))).toEqual([]);
      review.decisions.forEach((decision, nth) => {
        const hidden = hiddenFrom(seat, game.chosen[seat]![nth]!);
        expect(hidden.length + tilesIn(decision.hand).length).toBeGreaterThan(0);
        expect(tilesIn(decision).filter((tile) => hidden.includes(tile))).toEqual([]);
      });
    }
  });

  it("is nobody else's, and says at once that there is nothing, just as for a game there never was", async () => {
    persist(storage, game);
    expect(await reviews.review(room(), "ann")).toBeDefined();
    const since = performance.now();
    for (const [matchId, who] of [[room(), "eve"], [room(), "device-ann"], [room(), "#00001"], ["no-such-room", "ann"], ["", "ann"]] as const) {
      expect(await reviews.review(matchId, who)).toBeUndefined();
    }
    expect(performance.now() - since).toBeLessThan(1_000);
    expect(logged).toEqual([]);
  });

  it("is refused while the game is on", async () => {
    persist(storage, { match: game.match, events: game.events.slice(0, -1) });
    expect(await service(storage, 300).review(room(), "ann")).toBeUndefined();
    expect(logged).toEqual([]);
  });

  it("waits for what another server is still writing", async () => {
    const other = await database.open();
    try {
      const late = game.events.at(-3)!;
      await storage.saveMatchStarted(game.match);
      const asked = service(other).review(room(), "ann");
      for (const entry of game.events) if (entry !== late) await storage.appendMatchEvent(room(), entry);
      await storage.saveMatchFinished({ matchId: room(), finishedAt: 1 });
      const early = await Promise.race([asked, new Promise((resolve) => setTimeout(() => resolve("still waiting"), 500))]);
      expect(early).toBe("still waiting");
      await storage.appendMatchEvent(room(), late);
      expect((await asked)?.decisions).toHaveLength(21);
    } finally {
      await other.close();
    }
  });

  it("reads a game that somebody left after it was over", async () => {
    const { seq, event } = game.events.at(-1)!;
    const left = { seq: seq + 1, event: { type: "PLAYER_LEFT" as const, gameId: room(), eventSeq: event.eventSeq + 1, playerId: "1" } };
    persist(storage, { match: game.match, events: [...game.events, left] });
    expect((await reviews.review(room(), "ann"))!.decisions).toHaveLength(21);
  });

  it.each([
    ["one event", (index: number) => index !== 40],
    ["the last events", (index: number, all: number) => index < all - 9]
  ])("gives up on a game with %s missing, and says so in the log", async (_what, isThere) => {
    persist(storage, { match: game.match, events: game.events.filter((_entry, index, { length }) => isThere(index, length)) });
    await storage.saveMatchFinished({ matchId: room(), finishedAt: 1 });
    expect(await service(storage, 300).review(room(), "ann")).toBeUndefined();
    expect(logged).toEqual([`[review] game ${room()} is over, but some of its events are missing`]);
  });

  it("reads a game from before Lightning, and before names were kept", async () => {
    const { lightningSeats: _seats, ...match } = plain.match;
    const players = match.players.map(({ name: _name, ...seat }, index) => ({ ...seat, displayId: `#0000${index}` }));
    persist(storage, { match: { ...match, players }, events: plain.events });
    const review = (await reviews.review(match.matchId, "ben"))!;
    expect(review.names).toEqual(["#00000", "#00001", "#00002", "#00003"]);
    expect(review.decisions).toHaveLength(7);
    expect(review.decisions.every(({ revealed }) => revealed.length === 0)).toBe(true);
  });

  it("does not name a bot, and calls a guest what the table did", async () => {
    const [ann, ...others] = plain.match.players;
    const players = [ann!, { ...others[0]!, userId: undefined, displayId: "#04217", name: undefined }, { seatIndex: 2, corePlayerId: "3", kind: "bot" as const, displayId: "#59664" }, others[2]!];
    persist(storage, { match: { ...plain.match, players }, events: plain.events });
    expect((await reviews.review(plain.match.matchId, "ann"))!.names).toEqual([NAMES.ann, "#04217", null, NAMES.dan]);
  });

  it("forgets the name of a deleted account, and gives its seat to nobody", async () => {
    persist(storage, game);
    await reviews.review(room(), "ann");
    await storage.anonymizeUserInMatches("ben");
    const review = (await reviews.review(room(), "ann"))!;
    expect(review.names[1]).toMatch(/^#\d{5}$/);
    expect(JSON.stringify(review)).not.toContain(NAMES.ben);
    expect(review.decisions).toHaveLength(21);
    for (const who of ["ben", "device-ben", "undefined", ""]) expect(await reviews.review(room(), who)).toBeUndefined();
  });

  it("does not tell the name that a server from before names left behind", async () => {
    const players = game.match.players.map((seat) => (seat.userId === "ben" ? { ...seat, userId: undefined } : seat));
    persist(storage, { match: { ...game.match, players }, events: game.events });
    expect(JSON.stringify(await reviews.review(room(), "ann"))).not.toContain(NAMES.ben);
  });

  it.each([
    ["seats", `UPDATE matches SET players_json = '{"a":1}'`],
    ["seats with Lightning", `UPDATE matches SET lightning_seats = '[7]'`],
    ["owners of Lightning", `UPDATE matches SET lightning_seats = '[]'`],
    ["seed", `UPDATE matches SET seed = 'another'`],
    ["number of rounds", `UPDATE matches SET number_of_rounds = 2`],
    ["event", `UPDATE match_events SET event_json = 'null' WHERE seq = 10`],
    ["order of events", `UPDATE match_events SET event_json = (SELECT e.event_json FROM match_events e WHERE e.seq = 11) WHERE seq = 10`]
  ])("treats a game with broken %s as none, and logs it without a word of what is in it", async (_what, spoil) => {
    persist(storage, game);
    await reviews.review(room(), "ann");
    await database.run(spoil);
    expect(await reviews.review(room(), "ann")).toBeUndefined();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatch(/^\[review\] game room-1 cannot be read \(\w+\)$/);
  });

  it("lets a failure of the database itself through: that is not a missing game", async () => {
    const broken = { ...storage, getReviewMatch: () => Promise.reject(new Error("no connection")) } as unknown as ReviewStore;
    await expect(service(broken).review(room(), "ann")).rejects.toThrow("no connection");
  });
});
