import { FRIENDS_CONFIG, INVITE_COINS, STARTING_COINS } from "@domino-poker/shared";
import { Pool, type PoolClient } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BanRecord } from "../../src/admin/AdminStore.js";
import { InviteBonuses, type InviteBonusesOptions } from "../../src/friends/InviteBonuses.js";
import { SocialHub } from "../../src/social/SocialHub.js";
import type { FinishedGamesStore } from "../../src/storage/finishedGames.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { ReferralStore } from "../../src/storage/ReferralStore.js";
import type { ScriptRunner } from "../../src/storage/script.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { FakeClock } from "../cup/fakeClock.js";
import { publicKeyOf } from "../cup/keys.js";
import { createTestSchema, describeIfPostgres, postgresUrl, type TestSchema } from "../cup/pgSchema.js";

/** From the game that was the last one needed to the coins, whatever happens to the server in between. */

const MINUTE = 60_000;
const DAY = 86_400_000;
const { paidFriends, paidDays } = FRIENDS_CONFIG;
const { joined, played, inviter } = INVITE_COINS;
/** Late in the evening, the first of the days that are counted. */
const START = Date.UTC(2027, 0, 1, 23, 30);

type Storage = SqliteStorage | PostgresStorage;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  // SQLite has one process: the second server is there for PostgreSQL alone.
  return { storage, second: storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("invite_bonuses");
  const [storage, second] = [await PostgresStorage.open(schema.url), await PostgresStorage.open(schema.url)];
  const drop = async () => {
    await Promise.all([storage.close(), second.close()]);
    await schema.drop();
  };
  return { storage, second, drop };
};

/** People, their games and their purses, in whatever database. */
class World {
  now = START;
  private count = 0;

  constructor(
    readonly storage: Storage,
    private readonly wallet = new WalletService({ coins: storage, clock: () => this.now })
  ) {}

  async join(id: string): Promise<void> {
    await this.storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: this.now, updatedAt: this.now });
    await this.wallet.grantSignupBonus(id);
  }

  /** `friends` come by the link of `host`, who is here longer. `coins` off: as a claim is written while the bonus is switched off. */
  async invite(host: string, friends: readonly string[], coins = true): Promise<void> {
    const store = new ReferralStore(this.storage);
    const code = await store.codeOf(host, this.now - DAY);
    for (const friend of friends) {
      await this.join(friend);
      expect(await store.claim(friend, code, this.now)).toMatchObject({ answer: "claimed" });
      if (!coins) await this.storage.runScript(withoutTheStart(friend), () => true);
    }
  }

  /** A finished game on each of the `days`, counted from the start. */
  async play(who: string, mode: "mp" | "sp", ...days: readonly number[]): Promise<void> {
    for (const day of days) {
      const how = mode === "sp" ? { difficulty: "hard" as const, durationMs: 300_000 } : {};
      const completedAt = START + day * DAY;
      await this.storage.recordGameResult({ id: `g${(this.count += 1)}`, userId: who, mode, placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt, ...how });
      this.now = Math.max(this.now, completedAt + 1);
    }
  }

  /** What each of them has beside the start every account gets. */
  async purses(...ids: readonly string[]): Promise<number[]> {
    return Promise.all(ids.map(async (id) => (await this.wallet.getBalance(id)) - STARTING_COINS));
  }

  /** Every payment there is. */
  async payments(...ids: readonly string[]): Promise<string[]> {
    const rows = await Promise.all(ids.map(async (id) => (await this.storage.exportUserLedger(id)).filter(({ reason }) => reason === "invite_bonus").map(({ ref, delta }) => `${id}: ${ref} ${delta}`)));
    return rows.flat().sort();
  }

  balanceOf = (id: string): Promise<number> => this.wallet.getBalance(id);
}

/** All that bob and ann are ever paid for bob. */
const WHOLE = [`ann: bob:played ${inviter}`, `bob: bob:joined ${joined}`, `bob: bob:played ${played}`];
const ENOUGH = [0, 0, 1, 1, 2] as const;

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the coins for an invited friend on $name", ({ open, available }) => {
  describe.runIf(available)("from the last game to the purse", () => {
    let world: World;
    let second: Storage;
    let drop: () => Promise<void>;
    let isOn: boolean;
    let online: string[];
    let told: [who: string, balance: number][];
    let logged: string[];
    let started: InviteBonuses[];

    /** A server with this part of it. It does nothing by itself until `start`. */
    const server = (options: Partial<InviteBonusesOptions> = {}): InviteBonuses => {
      const bonuses = new InviteBonuses({
        db: world.storage,
        games: world.storage,
        online: () => online,
        isOn: () => isOn,
        balanceOf: world.balanceOf,
        tell: (userId, balance) => void told.push([userId, balance - STARTING_COINS]),
        clock: () => world.now,
        log: (line) => void logged.push(line),
        ...options
      });
      started.push(bonuses);
      return bonuses;
    };

    beforeEach(async () => {
      const opened = await open();
      ({ second, drop } = opened);
      world = new World(opened.storage);
      [isOn, online, told, logged, started] = [true, [], [], [], []];
      await world.join("ann");
    });

    afterEach(async () => {
      await Promise.all(started.map((bonuses) => bonuses.stop()));
      await drop();
      expect(logged).toEqual([]);
    });

    describe("when", () => {
      it("the fifth game on the third day pays both within a minute, five games on two days pay nobody", async () => {
        await world.invite("ann", ["bob", "cat"]);
        const bonuses = server();
        await world.play("cat", "mp", 0, 0, 0, 1, 1);
        await world.play("bob", "mp", 0, 0, 1, 1);
        await bonuses.round();
        expect(await world.purses("ann", "bob", "cat")).toEqual([0, joined, joined]);
        await world.play("bob", "sp", 2);
        await bonuses.round();
        expect(await world.purses("ann", "bob", "cat")).toEqual([inviter, joined + played, joined]);
        await bonuses.round();
        expect(await world.payments("ann", "bob")).toEqual(WHOLE);
      });

      it("the eleventh friend is paid at once, and their inviter on the day the first of the ten is 30 days old, once", async () => {
        const friends = Array.from({ length: paidFriends + 1 }, (_, n) => `bob-${n}`);
        await world.invite("ann", friends);
        const bonuses = server();
        for (const [n, friend] of friends.entries()) {
          await world.play(friend, "mp", ...ENOUGH);
          // The first is paid a day before the others.
          await bonuses.round();
          if (n === 0) world.now += DAY;
        }
        const last = friends.at(-1)!;
        expect(await world.purses("ann", last)).toEqual([paidFriends * inviter, joined + played]);
        const firstPaid = world.now - DAY;

        world.now = firstPaid + paidDays * DAY - 1;
        await bonuses.round();
        expect(await world.purses("ann")).toEqual([paidFriends * inviter]);
        world.now += 1;
        await Promise.all([bonuses.round(), server({ db: second, games: second }).round()]);
        expect(await world.purses("ann", last)).toEqual([(paidFriends + 1) * inviter, joined + played]);
        await vi.waitFor(() => expect(told.at(-1)).toEqual(["ann", (paidFriends + 1) * inviter]));
        world.now += 90 * DAY;
        await bonuses.round();
        expect(await world.payments("ann")).toHaveLength(paidFriends + 1);
      });

      it("who has just finished a game online is paid without waiting for the round", async () => {
        const bonuses = server();
        bonuses.start();
        await world.invite("ann", ["bob"]);
        await world.play("bob", "mp", ...ENOUGH);
        bonuses.look("bob");
        await vi.waitFor(async () => expect(await world.payments("ann", "bob")).toEqual(WHOLE));
        await vi.waitFor(() => expect(told).toEqual([["bob", joined + played], ["ann", inviter]]));
      });

      it("somebody who opens a page, and somebody who has left, are looked at then", async () => {
        const clock = new FakeClock(START);
        const bonuses = server({ online: () => [] });
        bonuses.start();
        const hub = new SocialHub({
          circleOf: async () => new Map(),
          onVisit: (userId) => bonuses.look(userId),
          lastSeen: { now: async () => undefined },
          clock: clock.now,
          createScheduler: clock.createScheduler,
          log: (line) => void logged.push(line)
        });
        const page = (userId: string) => ({ id: `page of ${userId}`, userId, publicKey: publicKeyOf(userId), name: userId, send: () => undefined });
        await world.invite("ann", ["bob", "cat"]);
        await world.play("bob", "mp", ...ENOUGH);
        hub.connected(page("bob"));
        await vi.waitFor(async () => expect(await world.payments("ann", "bob")).toEqual(WHOLE));

        const cats = page("cat");
        hub.connected(cats);
        expect([...hub.online()].sort()).toEqual(["bob", "cat"]);
        await world.play("cat", "mp", ...ENOUGH);
        hub.disconnected(cats);
        clock.advance(MINUTE);
        expect(hub.online()).toEqual(["bob"]);
        await vi.waitFor(async () => expect(await world.purses("cat")).toEqual([joined + played]));
        await hub.stop();
      });

      it("the server looks by itself as it starts and every minute after", async () => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        try {
          await world.invite("ann", ["bob"]);
          await world.play("bob", "mp", ...ENOUGH.slice(1));
          const bonuses = server();
          const round = vi.spyOn(bonuses, "round");
          bonuses.start();
          await round.mock.results[0]!.value;
          expect(await world.purses("bob")).toEqual([joined]);
          await world.play("bob", "sp", 2);
          await vi.advanceTimersByTimeAsync(MINUTE);
          expect(round).toHaveBeenCalledTimes(2);
          await round.mock.results[1]!.value;
          expect(await world.payments("ann", "bob")).toEqual(WHOLE);
        } finally {
          vi.useRealTimers();
        }
      });
    });

    describe("a payment is made once, or is still open", () => {
      it.each(["before", "after"] as const)("wherever the server dies, %s what it was doing was done", async (moment) => {
        let survived = false;
        for (let calls = 0; !survived; calls += 1) {
          const [host, friend] = [`ann-${calls}`, `bob-${calls}`];
          await world.join(host);
          await world.invite(host, [friend]);
          await world.play(friend, "mp", ...ENOUGH);
          online = [friend];
          const doomed = mortal(world.storage, calls, moment);
          await server({ db: doomed.storage, games: doomed.storage }).round();
          survived = !doomed.isDead();
          logged.length = 0;

          await server().round();
          await server().round();
          expect(await world.payments(host, friend), `died after ${calls}`).toEqual([`${host}: ${friend}:played ${inviter}`, `${friend}: ${friend}:joined ${joined}`, `${friend}: ${friend}:played ${played}`]);
          expect(await world.purses(host, friend)).toEqual([inviter, joined + played]);
        }
      });

      it("two servers on one database, and the same game reported twice at once, pay once", async () => {
        const [one, other] = [server(), server({ db: second, games: second })];
        [one, other].forEach((each) => each.start());
        for (let n = 0; n < 10; n += 1) {
          const [host, friend] = [`ann-${n}`, `bob-${n}`];
          await world.join(host);
          await world.invite(host, [friend], n % 2 === 0);
          await world.play(friend, "mp", ...ENOUGH);
          online = [friend];
          for (const each of [one, other, one, other]) each.look(friend);
          await Promise.all([one.round(), other.round(), one.round(), other.round()]);
          await vi.waitFor(async () => expect(await world.purses(host, friend)).toEqual([inviter, joined + played]));
          expect(await world.payments(host, friend)).toHaveLength(3);
        }
      });
    });

    describe("while the bonus is switched off", () => {
      it("nothing is paid, and all that is owed comes when it is on again, once", async () => {
        let asked = 0;
        const db: ScriptRunner = { runScript: (script, keep) => ((asked += 1), world.storage.runScript(script, keep)) };
        const bonuses = server({ db });
        isOn = false;
        await world.invite("ann", ["bob", "cat"], false);
        await world.play("bob", "mp", ...ENOUGH);
        online = ["bob"];
        await bonuses.round();
        bonuses.start();
        bonuses.look("bob");
        await bonuses.round();
        expect(await world.payments("ann", "bob", "cat")).toEqual([]);
        expect(asked).toBe(0);

        isOn = true;
        bonuses.roundNow();
        await vi.waitFor(async () => expect(await world.payments("ann", "bob", "cat")).toEqual([WHOLE[0], WHOLE[1], WHOLE[2], `cat: cat:joined ${joined}`]));
        await bonuses.round();
        expect(await world.purses("ann", "bob", "cat")).toEqual([inviter, joined + played, joined]);
        await vi.waitFor(() => expect(new Map(told)).toEqual(new Map([["ann", inviter], ["bob", joined + played], ["cat", joined]])));
      });

      it("it ends a round in the middle, and the rest is paid later", async () => {
        const friends = ["bob-0", "bob-1", "bob-2"];
        await world.invite("ann", friends);
        for (const friend of friends) await world.play(friend, "mp", ...ENOUGH);
        const db: ScriptRunner = {
          runScript: async (script, keep) => {
            const answer = await world.storage.runScript(script, keep);
            isOn = (await world.payments("ann")).length === 0;
            return answer;
          }
        };
        await server({ db }).round();
        expect(await world.payments("ann")).toHaveLength(1);
        isOn = true;
        await server().round();
        expect(await world.purses("ann", ...friends)).toEqual([3 * inviter, ...friends.map(() => joined + played)]);
      });

      it("a friend whose bonus for playing is paid gets the one for coming with it", async () => {
        await world.invite("ann", ["bob"], false);
        await world.play("bob", "mp", ...ENOUGH);
        expect(await new ReferralStore(world.storage).played("bob", world.now)).toEqual([{ userId: "bob", coins: joined }, { userId: "bob", coins: played }, { userId: "ann", coins: inviter }]);
        await server().round();
        expect(await world.payments("ann", "bob")).toEqual(WHOLE);
      });
    });

    describe("an invited account that is banned", () => {
      const ban = (userId: string, end: Partial<BanRecord> = {}) =>
        world.storage.createBan({ id: `ban of ${userId}`, userId, reason: "r", kind: "permanent", durationLabel: "for good", createdAt: world.now, createdBy: "admin", ...end });

      it("brings nobody coins while it is banned: not itself, not who invited it; and all of them when it is not any more", async () => {
        await world.invite("ann", ["bob"], false);
        await world.play("bob", "mp", ...ENOUGH);
        await ban("bob");
        online = ["bob"];
        const bonuses = server();
        await bonuses.round();
        expect(await world.payments("ann", "bob")).toEqual([]);
        const store = new ReferralStore(world.storage);
        expect([await store.payJoined("bob", world.now), await store.played("bob", world.now)]).toEqual([[], []]);
        await world.storage.revokeBan("ban of bob", world.now);
        online = [];
        await bonuses.round();
        expect(await world.payments("ann", "bob")).toEqual(WHOLE);
      });

      it("does not bring its inviter coins either when it waits for a free place, and holds up nobody behind it", async () => {
        const friends = Array.from({ length: paidFriends }, (_, n) => `bob-${n}`);
        await world.invite("ann", [...friends, "cat", "dan"]);
        const bonuses = server();
        for (const friend of [...friends, "cat", "dan"]) {
          await world.play(friend, "mp", ...ENOUGH);
          await bonuses.round();
          world.now += 1;
        }
        world.now += paidDays * DAY;
        await ban("cat", { kind: "temporary", expiresAt: world.now + DAY });
        await bonuses.round();
        const paidFor = async (): Promise<string[]> => (await world.payments("ann")).filter((line) => /cat|dan/u.test(line));
        expect(await paidFor()).toEqual([`ann: dan:played ${inviter}`]);
        await bonuses.round();
        expect(await new ReferralStore(world.storage).waitingInviters(world.now)).toEqual([]);

        world.now += DAY;
        await bonuses.round();
        expect(await paidFor()).toEqual([`ann: cat:played ${inviter}`, `ann: dan:played ${inviter}`]);
      });
    });

    describe("an open invitation", () => {
      it("is one whose friend has not been paid for playing; the coins for coming are paid once, and only to who is there and came by a link", async () => {
        const store = new ReferralStore(world.storage);
        await world.invite("ann", ["bob", "cat", "dan"]);
        await world.invite("ann", ["eve", "fay"], false);
        await store.played("cat", world.now);
        for (const gone of ["dan", "fay"]) await world.storage.hardDeleteUser(gone);
        const everybody = ["ann", "bob", "cat", "dan", "eve", "fay", "nobody"];
        const open = await store.openOf(["ann", "bob", "cat", "eve", "nobody"]);
        expect([...open].sort((one, other) => one.invitedId.localeCompare(other.invitedId))).toEqual([{ invitedId: "bob", owesJoined: false }, { invitedId: "eve", owesJoined: true }]);
        expect(await store.openOf([])).toEqual([]);
        expect([await store.openAfter("", 9), await store.openAfter("bob", 1), await store.openAfter("fay", 9)]).toEqual([["bob", "dan", "eve", "fay"], ["dan"], []]);

        for (const id of everybody.filter((who) => who !== "eve")) expect(await store.payJoined(id, world.now)).toEqual([]);
        expect(await Promise.all([1, 2, 3].map(() => store.payJoined("eve", world.now)))).toContainEqual([{ userId: "eve", coins: joined }]);
        expect(await world.purses("eve", "bob", "ann")).toEqual([joined, joined, inviter]);
        expect(await store.openOf(["eve"])).toEqual([{ invitedId: "eve", owesJoined: false }]);
      });
    });

    describe("what it costs", () => {
      it("after a game nobody is asked for their games but who has an open invitation", async () => {
        await world.join("eve");
        await world.invite("ann", ["bob", "cat"]);
        await world.play("cat", "mp", ...ENOUGH);
        await server().round();
        const asked: string[] = [];
        const bonuses = server({ games: watched(world.storage, asked) });
        bonuses.start();
        ["ann", "bob", "cat", "eve"].forEach((who) => bonuses.look(who));
        await vi.waitFor(() => expect(asked).toContain("bob"));
        await bonuses.round();
        await world.invite("ann", ["dan"]);
        asked.length = 0;
        bonuses.look("dan");
        await vi.waitFor(() => expect(asked).toContain("dan"));
        await bonuses.stop();
        expect(asked).toEqual(["dan"]);
      });

      it("a round looks at who is online and at a hundred others, and so at everybody in time", async () => {
        const friends = Array.from({ length: 250 }, (_, n) => `bob-${n}`);
        for (const friend of friends) await world.join(friend);
        await world.storage.runScript(cameBy("ann", friends), () => true);
        const asked: string[] = [];
        const bonuses = server({ games: watched(world.storage, asked) });
        online = ["bob-7", "ann", "eve"];
        const counts: number[] = [];
        const met = new Set<string>();
        for (let round = 0; round < 3; round += 1) {
          await bonuses.round();
          expect(asked.filter((who) => who === "bob-7")).toHaveLength(1);
          counts.push(asked.length);
          asked.splice(0).forEach((who) => met.add(who));
        }
        expect(met.size).toBe(friends.length);
        expect(Math.max(...counts)).toBeLessThanOrEqual(101);
        // And from the first again.
        await bonuses.round();
        expect(asked.length).toBeGreaterThanOrEqual(100);
      });

      it("one account whose games can not be read holds up no other, and the log names nobody", async () => {
        await world.invite("ann", ["bob", "cat"]);
        for (const friend of ["bob", "cat"]) await world.play(friend, "mp", ...ENOUGH);
        const games: FinishedGamesStore = {
          ...gamesOf(world.storage),
          countServerGames: async (userId) => {
            if (userId === "bob") throw Object.assign(new Error(`no games of ${userId}`), { code: "57014" });
            return world.storage.countServerGames(userId);
          }
        };
        await server({ games }).round();
        expect(await world.purses("ann", "bob", "cat")).toEqual([inviter, joined, joined + played]);
        expect(logged.splice(0)).toEqual(["[friends] 1 of 2 could not be looked at for the bonus of an invited friend, and will be again (Error 57014)"]);
        await server().round();
        expect(await world.purses("ann", "bob")).toEqual([2 * inviter, joined + played]);
      });

      it("a database that does not answer keeps nobody waiting, and is asked again", async () => {
        await world.invite("ann", ["bob"]);
        await world.play("bob", "mp", ...ENOUGH);
        let answer = (): void => undefined;
        const silence = new Promise<void>((resolve) => (answer = resolve));
        let isDown = true;
        let waiting = 0;
        const db: ScriptRunner = {
          runScript: async (script, keep) => {
            if (!isDown) return world.storage.runScript(script, keep);
            waiting += 1;
            await silence;
            throw Object.assign(new Error("a row of bob"), { code: "08006" });
          }
        };
        const bonuses = server({ db });
        bonuses.start();
        expect(bonuses.look("bob")).toBeUndefined();
        await vi.waitFor(() => expect(waiting).toBe(2));
        isDown = false;
        answer();
        await vi.waitFor(() => expect(logged).toHaveLength(2));
        expect(new Set(logged.splice(0))).toEqual(new Set(["[friends] nobody was looked at for the bonus of an invited friend this time (Error 08006)"]));
        await bonuses.round();
        expect(await world.payments("ann", "bob")).toEqual(WHOLE);
      });
    });

    describe("both hear of their coins", () => {
      it("each with what is in the purse then, and nobody else", async () => {
        await world.invite("ann", ["bob", "cat"]);
        await world.play("bob", "mp", ...ENOUGH);
        const bonuses = server();
        await bonuses.round();
        // Of two at once each account hears once.
        bonuses.paid([{ userId: "cat", coins: 1 }, { userId: "cat", coins: 2 }]);
        await bonuses.stop();
        expect(told).toEqual([["bob", joined + played], ["ann", inviter], ["cat", joined]]);
      });

      it("of several payments at once the last that is told is the newest", async () => {
        const friends = ["bob", "cat", "dan"];
        await world.invite("ann", friends);
        for (const friend of friends) await world.play(friend, "mp", ...ENOUGH);
        let slow = 30;
        const balanceOf = async (userId: string): Promise<number> => {
          const balance = await world.balanceOf(userId);
          await new Promise((resolve) => setTimeout(resolve, (slow = Math.max(0, slow - 10))));
          return balance;
        };
        const bonuses = server({ balanceOf });
        await bonuses.round();
        await bonuses.stop();
        expect(told.filter(([who]) => who === "ann").at(-1)).toEqual(["ann", 3 * inviter]);
      });

      it("a purse that can not be read is not told, its coins are there, and the next one is told", async () => {
        await world.invite("ann", ["bob"]);
        await world.play("bob", "mp", ...ENOUGH);
        const balanceOf = async (userId: string): Promise<number> => {
          if (userId === "bob") throw new Error("no purse of bob");
          return world.balanceOf(userId);
        };
        const bonuses = server({ balanceOf });
        await bonuses.round();
        await bonuses.stop();
        expect(told).toEqual([["ann", inviter]]);
        expect(await world.payments("ann", "bob")).toEqual(WHOLE);
        expect(logged.splice(0)).toEqual(["[friends] somebody was not told of their coins (Error)"]);
      });
    });

    describe("the server stops", () => {
      it("the payment under way is finished, no other is begun, and nothing asks the database after that", async () => {
        const friends = ["bob-0", "bob-1", "bob-2"];
        await world.invite("ann", friends);
        for (const friend of friends) await world.play(friend, "mp", ...ENOUGH);
        let isClosed = false;
        let hasPlayedEnough = false;
        let stopping: Promise<void> | undefined;
        const games: FinishedGamesStore = {
          ...gamesOf(world.storage),
          countFinishedGames: (userId, from, to) => ((hasPlayedEnough = true), world.storage.countFinishedGames(userId, from, to))
        };
        const db: ScriptRunner = {
          runScript: async (script, keep) => {
            // The server is told to stop just as it begins to pay, and the database takes its time.
            if (hasPlayedEnough) {
              stopping ??= bonuses.stop();
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
            expect(isClosed).toBe(false);
            return world.storage.runScript(script, keep);
          }
        };
        const bonuses = server({ db, games });
        bonuses.start();
        await vi.waitFor(() => expect(stopping).toBeDefined());
        await stopping;
        isClosed = true;
        expect(await world.payments("ann")).toHaveLength(1);
        expect(told.map(([who]) => who).sort()).toEqual(["ann", expect.stringMatching(/^bob-\d$/u)]);
        bonuses.look("bob-1");
        bonuses.roundNow();
        await bonuses.round();
        expect(await world.payments("ann")).toHaveLength(1);

        await server().round();
        expect(await world.payments("ann")).toHaveLength(3);
      });
    });
  });
});

describeIfPostgres("a server that dies inside a transaction, on PostgreSQL", () => {
  let schema: TestSchema;
  let storage: PostgresStorage;

  beforeEach(async () => {
    schema = await createTestSchema("invite_deaths");
    storage = await PostgresStorage.open(schema.url);
  });

  afterEach(async () => {
    await storage.close();
    await schema.drop();
  });

  it("after any statement, leaves the whole payment or nothing of it, and the next server pays the rest once", async () => {
    const world = new World(storage);
    let survived = false;
    let paidInPart = 0;
    for (let statements = 0; !survived; statements += 1) {
      const [host, friend] = [`ann-${statements}`, `bob-${statements}`];
      await world.join(host);
      await world.invite(host, [friend], false);
      await world.play(friend, "mp", ...ENOUGH);
      const serve = (database: PostgresStorage): InviteBonuses =>
        new InviteBonuses({ db: database, games: database, online: () => [friend], isOn: () => true, balanceOf: world.balanceOf, tell: () => undefined, clock: () => world.now, log: () => undefined });

      const pool = new DyingPool(schema.url);
      const doomed = await PostgresStorage.fromPool(pool as never);
      pool.left = statements;
      await serve(doomed).round();
      survived = !pool.isDead;
      await pool.end();
      const after = await world.payments(host, friend);
      const purses = await world.purses(host, friend);
      // Either only the start, or everything: a friend paid for playing has an inviter who is paid or who waits.
      expect([[0, 0], [0, joined], [inviter, joined + played]], `died after ${statements}`).toContainEqual(purses);
      expect(after).toHaveLength(purses[0] === 0 ? (purses[1] === 0 ? 0 : 1) : 3);
      if (after.length === 1) paidInPart += 1;

      await serve(storage).round();
      expect(await world.payments(host, friend), `died after ${statements}`).toHaveLength(3);
      expect(await world.purses(host, friend)).toEqual([inviter, joined + played]);
    }
    expect(paidInPart).toBeGreaterThan(0);
  }, 120_000);
});

/** The database as a process has it that dies after `left` more statements: its connections are cut, and no transaction of it ends. */
class DyingPool {
  left = Infinity;
  isDead = false;
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString, max: 4 });
    this.pool.on("error", () => undefined);
  }

  private live(): void {
    if (this.left <= 0) {
      this.isDead = true;
      throw new Error("the process is dead");
    }
    this.left -= 1;
  }

  async query(text: string, values?: unknown[]): Promise<never> {
    this.live();
    return (await this.pool.query(text, values)) as never;
  }

  async connect(): Promise<{ query: PoolClient["query"]; release: () => void }> {
    const client = await this.pool.connect();
    const query = async (text: string, values?: unknown[]): Promise<unknown> => (this.live(), client.query(text, values));
    return { query: query as unknown as PoolClient["query"], release: () => client.release(this.isDead) };
  }

  end(): Promise<void> {
    return this.pool.end();
  }
}

/** What the server asks a database, as methods that can be taken along. */
const gamesOf = (storage: Storage): FinishedGamesStore => ({
  countFinishedGames: (userId, from, to) => storage.countFinishedGames(userId, from, to),
  listPlayedDays: (userId, from) => storage.listPlayedDays(userId, from),
  countServerGames: (userId) => storage.countServerGames(userId)
});

/** Writes down whose games are asked for. */
const watched = (storage: Storage, asked: string[]): FinishedGamesStore => ({
  ...gamesOf(storage),
  countServerGames: (userId) => {
    asked.push(userId);
    return storage.countServerGames(userId);
  }
});

/** The database of a process that dies with its `calls + 1`st request, before or after that was carried out. */
function mortal(storage: Storage, calls: number, moment: "before" | "after") {
  let left = calls;
  let isDead = false;
  const live = async <T>(request: () => Promise<T>): Promise<T> => {
    if (isDead) throw new Error("the process is dead");
    left -= 1;
    if (left >= 0) return request();
    isDead = true;
    if (moment === "after") await request();
    throw new Error("the process is dead");
  };
  const games = gamesOf(storage);
  const dying: ScriptRunner & FinishedGamesStore = {
    runScript: (script, keep) => live(() => storage.runScript(script, keep)),
    countFinishedGames: (userId, from, to) => live(() => games.countFinishedGames(userId, from, to)),
    listPlayedDays: (userId, from) => live(() => games.listPlayedDays(userId, from)),
    countServerGames: (userId) => live(() => games.countServerGames(userId))
  };
  return { storage: dying, isDead: () => isDead };
}

/** Takes back the coins for coming by the link, as if they had never been paid. */
function* withoutTheStart(invitedId: string) {
  yield { sql: `DELETE FROM coin_ledger WHERE user_id = @1 AND reason = 'invite_bonus'`, values: [invitedId] };
  yield { sql: `UPDATE coin_balances SET balance = balance - ${joined} WHERE user_id = @1`, values: [invitedId] };
}

/** Invitations straight into the table. */
function* cameBy(inviterId: string, invited: readonly string[]) {
  for (const invitedId of invited) {
    yield { sql: `INSERT INTO referrals (invited_id, inviter_id, created_at) VALUES (@1, @2, 1)`, values: [invitedId, inviterId] };
  }
}
