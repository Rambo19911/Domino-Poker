import { CLASSIC_CONFIG, type Rules } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { mountClassic } from "../../src/classic/mountClassic.js";
import { mountCup } from "../../src/cup/mountCup.js";
import { meetings, type MeetingsOptions, type SatTogether } from "../../src/letters/meetings.js";
import type { ExtensionLink } from "../../src/net/GatewayExtension.js";
import { RoomManager } from "../../src/rooms/RoomManager.js";
import { MpStatsRecorder } from "../../src/stats/MpStatsRecorder.js";
import { LetterStore } from "../../src/storage/LetterStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { createTestSchema, describeIfPostgres } from "../cup/pgSchema.js";
import { inputOf, PACE } from "../cup/tableWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * Who sat together, as the letters read it, after matches of every game. The games are put together as the server does
 * it, and nobody does anything at a table: its clock plays every turn.
 */

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const PEOPLE = ["ann", "bob", "cat"];
const EVERYBODY = ["ann and bob", "ann and cat", "bob and ann", "bob and cat", "cat and ann", "cat and bob"];

interface Database {
  readonly storage: SqliteStorage | PostgresStorage;
  /** Where the games with rows of their own keep them. */
  readonly url: string;
  close(): Promise<void>;
}

interface Match {
  /** The account leaves its seat to a bot. Nobody can do that at a table of the cup. */
  leave?(who: string): Promise<void>;
  /** Plays on from the first round to the end. */
  playOut(): Promise<void>;
  close?(): Promise<void>;
}

/** Begins a match of the accounts and a guest, with bots in the seats that are left, and leaves it in its first round. */
type Game = (server: Database & { readonly clock: FakeClock; readonly satTogether: SatTogether }, accounts: readonly string[]) => Promise<Match>;

const rooms: Game = async ({ storage, clock, satTogether }, accounts) => {
  const stats = new MpStatsRecorder({ store: storage, clock: clock.now, satTogether });
  let isOver = false;
  const manager = new RoomManager({
    clock: clock.now,
    createTurnScheduler: clock.createScheduler,
    onMatchStarted: (record) => stats.matchStarted(record),
    onMatchEvents: (events) => stats.recordEvents(events),
    onMatchFinished: (matchId, standings, away) => {
      isOver = true;
      stats.gameOver(matchId, standings, away);
    }
  });
  manager.setUserIdResolver((clientId) => (clientId === "guest" ? undefined : clientId));
  const [host, ...others] = [...accounts, "guest"];
  const { id: roomId } = manager.createRoom(host!, { numberOfRounds: 1 });
  others.forEach((who, index) => manager.joinRoom(who, { roomId, seatIndex: index + 1 }));
  if (others.length < 3) manager.fillSeatsWithBots(host!);
  manager.startGame(host!);
  manager.advanceGame(roomId);
  return {
    leave: async (who) => void manager.forfeitInGame(who),
    playOut: async () => clock.runUntil(() => isOver)
  };
};

/** What every game with a database of its own is mounted with. */
const mountedWith = ({ storage, clock, satTogether }: Parameters<Game>[0]) => ({
  mode: "on" as const,
  auth: new AuthService({ store: storage, clock: clock.now }),
  wallet: new WalletService({ coins: storage, clock: clock.now }),
  clock: clock.now,
  createScheduler: clock.createScheduler,
  webOrigins: [],
  dev: true,
  trustProxy: false,
  startLoop: () => ({ kick: () => undefined, stop: async () => undefined }),
  satTogether
});

/** Nobody without an account comes to a table of the cup, and until a checkpoint is saved it asks its database for nothing. */
const cup: Game = async (server, accounts) => {
  const { clock } = server;
  const { tables } = mountCup({ ...mountedWith(server), databaseUrl: "postgres://nobody@127.0.0.1:1/none", pace: PACE, eyeOwners: undefined, onBalance: () => undefined, startLive: () => () => undefined })!;
  let isOver = false;
  tables.open(inputOf({ people: [...accounts, ...Array<null>(4 - accounts.length).fill(null)], rounds: 1, clock }), {
    onCheckpoint: () => undefined,
    onResult: () => {
      isOver = true;
    }
  });
  return { playOut: async () => clock.runUntil(() => isOver) };
};

const classicOf =
  (rules: Rules): Game =>
  async (server, accounts) => {
    const { clock, url } = server;
    const { rooms: manager, extension, stop } = mountClassic({
      ...mountedWith(server),
      databaseUrl: url,
      fives: "on",
      botPaceMs: PACE.botPaceMs,
      busyElsewhere: () => false,
      mayStartGame: () => true,
      matchChanged: () => undefined,
      profileOf: () => ({ avatar: null }),
      log: () => undefined
    })!;
    const links = [...accounts, undefined].map((userId): ExtensionLink => {
      const clientId = `device of ${userId ?? "a guest"}`;
      const link = { connectionId: clientId, clientId, userId, publicKey: userId === undefined ? undefined : publicKeyOf(userId), displayId: userId ?? "Guest" };
      return { ...link, capabilities: [classic.CLASSIC_CAPABILITY, classic.FIVES_CAPABILITY], send: () => undefined };
    });
    links.forEach((link) => extension.connected(link));
    extension.message(links[0]!, { type: "CLASSIC_CREATE", target: 50, entryFee: 0, rules });
    await manager.idle();
    const roomId = manager.open()[0]!.room.id;
    const state = () => manager.open()[0]!.room.state;
    for (const seat of [1, 2, 3]) extension.message(links[seat] ?? links[0]!, { type: links[seat] === undefined ? "CLASSIC_ADD_BOT" : "CLASSIC_SIT", roomId, seat });
    await manager.idle();
    clock.advance(CLASSIC_CONFIG.countdownMs);
    await manager.idle();
    expect(state()).toBe("PLAYING");
    return {
      leave: async (who) => {
        extension.message(links.find((link) => link.userId === who)!, { type: "CLASSIC_LEAVE", roomId });
        await manager.idle();
      },
      playOut: async () => {
        while (state() === "PLAYING") {
          clock.advance(clock.nextFireAt()! - clock.now());
          await manager.idle();
        }
      },
      close: stop
    };
  };

const everywhere: readonly (readonly [string, Game])[] = [["the rooms", rooms], ["the cup", cup]];
const onPostgres: readonly (readonly [string, Game])[] = [["Classic", classicOf("classic")], ["All Fives", classicOf("fives")]];

const databases = [
  {
    name: "SQLite",
    describe,
    games: everywhere,
    open: async (): Promise<Database> => {
      const storage = new SqliteStorage({ filename: ":memory:" });
      return { storage, url: ":memory:", close: () => storage.close() };
    }
  },
  {
    name: "PostgreSQL",
    describe: describeIfPostgres,
    games: [...everywhere, ...onPostgres],
    open: async (): Promise<Database> => {
      const schema = await createTestSchema("letters");
      const storage = await PostgresStorage.open(schema.url);
      const close = async (): Promise<void> => {
        await storage.close();
        await schema.drop();
      };
      return { storage, url: schema.url, close };
    }
  }
];

for (const { name, describe: describeOn, games, open } of databases) {
  describeOn(`who sat together (${name})`, () => {
    let database: Database;
    let letters: LetterStore;
    let clock: FakeClock;
    let logged: string[];
    let written: Promise<void>[];
    let match: Match | undefined;

    beforeEach(async () => {
      database = await open();
      letters = new LetterStore(database.storage);
      clock = new FakeClock(NOW);
      logged = [];
      written = [];
      match = undefined;
      for (const id of PEOPLE) await database.storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    });

    afterEach(async () => {
      await match?.close?.();
      await database.close();
    });

    /** The letters' own store, and the test knows when it is done. */
    const meet = (userIds: readonly string[], now: number): Promise<void> => {
      const done = letters.meet(userIds, now);
      written.push(done);
      return done;
    };

    const begin = async (game: Game, accounts: readonly string[], { store = { meet }, isOn = () => true }: Partial<MeetingsOptions> = {}): Promise<Match> => {
      match = await game({ ...database, clock, satTogether: meetings({ store, isOn, clock: clock.now, log: (line) => logged.push(line) }) }, accounts);
      return match;
    };

    /** Who has met whom in the 24 hours before `at`. */
    const met = async (at: number): Promise<string[]> => {
      await Promise.all(written);
      const each = await Promise.all(PEOPLE.map(async (who) => (await letters.metToday(who, at)).map((other) => `${who} and ${other.name}`)));
      return each.flat().sort();
    };

    describe.each(games)("a match of %s", (_name, game) => {
      it("lets everybody with an account meet everybody else from its first round until 24 hours after its end, also whoever left before it", async () => {
        const { leave, playOut } = await begin(game, PEOPLE);
        const begun = clock.now();
        expect(await met(begun)).toEqual(EVERYBODY);
        expect(await met(begun + DAY)).toEqual([]);

        await leave?.("cat");
        await playOut();
        const ended = clock.now();
        expect(ended).toBeGreaterThan(begun);
        expect(await met(ended + DAY - 1)).toEqual(EVERYBODY);
        expect(await met(ended + DAY)).toEqual([]);
        expect(logged).toEqual([]);
      });

      it("goes on to its end when nobody can write that down, and the log says no more than what kind of failure it was", async () => {
        const refused = Object.assign(new Error("ann met bob"), { code: "57P01", detail: "Key (user_id)=(ann)" });
        const { playOut } = await begin(game, PEOPLE, { store: { meet: () => Promise.reject(refused) } });
        await playOut();
        await vi.waitFor(() => expect(logged).toEqual(Array(2).fill("[letters] who sat together was not written down (Error 57P01)")));
      });

      it("leaves nothing while letters are switched off", async () => {
        const { playOut } = await begin(game, PEOPLE, { isOn: () => false });
        await playOut();
        expect([await met(clock.now()), written]).toEqual([[], []]);
      });

      it("leaves nothing of an account that sat with a guest and bots", async () => {
        const { playOut } = await begin(game, ["ann"]);
        await playOut();
        expect(await met(clock.now())).toEqual([]);
      });
    });
  });
}
