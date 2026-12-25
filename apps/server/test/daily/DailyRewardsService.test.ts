import { spinCoins, type WheelSpin } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DailyRewardsService, type WheelSpinAnswer } from "../../src/daily/DailyRewardsService.js";
import { TreeService } from "../../src/daily/TreeService.js";
import { parseRef } from "../../src/daily/wheel.js";
import type { GameResultRecord } from "../../src/storage/PlayerStatsStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { utcDayKey } from "../../src/time/utcDay.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

const MINUTE = 60_000;
const DAY = 1_440 * MINUTE;
const MIDNIGHT = Date.UTC(2026, 11, 25);
const NOON = MIDNIGHT - DAY / 2;

type Storage = SqliteStorage | PostgresStorage;
/** Two storages, as two server processes have them, on one database. */
type Open = () => Promise<{ readonly storages: readonly [Storage, Storage]; readonly close: () => Promise<void> }>;

const openSqlite: Open = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storages: [storage, storage], close: () => storage.close() };
};

const openPostgres: Open = async () => {
  const schema = await createTestSchema("wheel");
  const storages = [await PostgresStorage.open(schema.url), await PostgresStorage.open(schema.url)] as const;
  return {
    storages,
    close: async () => {
      for (const storage of storages) await storage.close();
      await schema.drop();
    }
  };
};

/** The store as one request sees it: its calls run one after the other, and something else happens right before the given one. */
const interrupted = (storage: Storage, before: number, happens: () => Promise<unknown>): Storage => {
  let calls = 0;
  let last: Promise<unknown> = Promise.resolve();
  return new Proxy(storage, {
    get: (target, name) => (...args: unknown[]) => {
      last = last.then(async () => {
        calls += 1;
        if (calls === before) await happens();
        return (Reflect.get(target, name) as (...given: unknown[]) => unknown).apply(target, args);
      });
      return last;
    }
  });
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the Daily Wheel on $name", ({ open, available }) => {
  describe.runIf(available)("for an account", () => {
    let now: number;
    let storage: Storage;
    let servers: readonly DailyRewardsService[];
    let close: () => Promise<void>;
    let games = 0;

    beforeEach(async () => {
      now = NOON;
      const opened = await open();
      close = opened.close;
      storage = opened.storages[0];
      servers = opened.storages.map(serverOn);
      for (const id of ["u1", "u2"]) await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await close();
    });

    /** The tree comes into the game at `MIDNIGHT`. */
    const serverOn = (store: Storage) => {
      const clock = () => now;
      return new DailyRewardsService({ store, clock, tree: new TreeService({ games: store, wallet: new WalletService({ coins: store, clock }), clock, firstDay: MIDNIGHT }) });
    };
    const finishGame = (over: Partial<GameResultRecord> = {}) =>
      storage.recordGameResult({ id: `g${(games += 1)}`, userId: "u1", mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now, ...over });
    const finishGames = async (count: number) => {
      for (let i = 0; i < count; i += 1) await finishGame();
    };
    const wheel = async () => (await servers[0]!.rewards("u1")).wheel;
    const spin = (ref: string | null, server = 0) => servers[server]!.spin("u1", parseRef(ref ?? "")!);
    const paid = async (ref: string | null, server = 0) => {
      const result = await spin(ref, server);
      if (!result.ok) throw new Error(`refused: ${ref}`);
      return result.answer;
    };
    const total = (spins: readonly WheelSpin[]) => spins.reduce((sum, { coins }) => sum + coins, 0);
    /** An ordinary spin on each of so many days before today. */
    const spinDaysBefore = async (days: number) => {
      const today = now;
      for (now = today - days * DAY; now < today; now += DAY) {
        await finishGame();
        await paid(`wheel:${utcDayKey(now)}:1`);
      }
    };

    it("a finished game gives a spin, the fourth of a day none, and one sent off too soon or left to the game none", async () => {
      expect(await servers[0]!.rewards("u1")).toEqual({
        serverDay: "20261224",
        secondsUntilReset: 43_200,
        wheel: { day: "20261224", earned: 0, used: 0, next: null, goldenDays: 0, goldenReady: 0 }
      });
      await finishGame({ away: 1 });
      await finishGame({ mode: "sp", difficulty: "hard", durationMs: 7 * 20_000 - 1 });
      await finishGame({ userId: "u2" });
      expect(await wheel()).toMatchObject({ earned: 0, next: null });
      await finishGame({ mode: "sp", difficulty: "hard", durationMs: 7 * 20_000 });
      expect(await wheel()).toMatchObject({ earned: 1, next: "wheel:20261224:1" });
      await finishGames(4);
      expect(await wheel()).toMatchObject({ earned: 3, used: 0, next: "wheel:20261224:1" });
    });

    it("the tree is beside the wheel from its first day on, and not a word of it before", async () => {
      now = MIDNIGHT - 1;
      await finishGame();
      expect(await servers[0]!.rewards("u1")).not.toHaveProperty("tree");
      now = MIDNIGHT;
      expect(await servers[0]!.rewards("u1")).toMatchObject({ serverDay: "20261225", tree: { step: 0, playedDays: 0, waiting: [], playedToday: false } });
      await finishGame();
      expect(await servers[0]!.rewards("u1")).toMatchObject({ tree: { step: 0, playedDays: 1, waiting: [], playedToday: true } });
    });

    it("a spin pays what its stops say, by the server's secure numbers, and the next answer has the spin after it", async () => {
      const guessed = vi.spyOn(Math, "random");
      await finishGames(3);
      const spins: WheelSpin[] = [];
      for (const n of [1, 2, 3]) {
        const answer = await paid(`wheel:20261224:${n}`);
        spins.push(answer.spin);
        expect(answer.spin.coins).toBe(spinCoins(answer.spin.stops));
        expect(answer).toEqual({
          spin: { ref: `wheel:20261224:${n}`, stops: expect.any(Array), coins: expect.any(Number) },
          balance: total(spins),
          wheel: { day: "20261224", earned: 3, used: n, next: n === 3 ? null : `wheel:20261224:${n + 1}`, goldenDays: 1, goldenReady: 0 }
        });
      }
      expect(guessed).not.toHaveBeenCalled();
      expect(await storage.listWheelSpins("u1", "20261224")).toEqual(spins);
      expect(await spin("wheel:20261224:3")).toMatchObject({ ok: true, answer: { spin: spins[2] } });
    });

    it("a ref sent again answers the same spin and pays nothing, also days later", async () => {
      await finishGames(2);
      const first = await paid("wheel:20261224:1");
      expect(await paid("wheel:20261224:1")).toEqual(first);
      now += 3 * DAY;
      expect(await paid("wheel:20261224:1", 1)).toMatchObject({ spin: first.spin, balance: first.balance, wheel: { day: "20261227", used: 0 } });
      expect(await storage.getBalance("u1")).toBe(first.balance);
    });

    it("a ref that is not the next one is refused with the present view", async () => {
      await finishGames(2);
      const view = await wheel();
      for (const ref of ["wheel:20261224:2", "wheel:20261225:1", "wheel:20261223:1", "wheel:gold:1"]) expect(await spin(ref), ref).toEqual({ ok: false, wheel: view });
      expect(await storage.getBalance("u1")).toBe(0);
    });

    it("yesterday's spin is there at 00:59 and gone at 01:00", async () => {
      now = MIDNIGHT - 10_000;
      await finishGames(2);
      now = MIDNIGHT + 59 * MINUTE;
      await finishGame();
      expect(await servers[0]!.rewards("u1")).toMatchObject({ serverDay: "20261225", secondsUntilReset: 23 * 3_600 + 60, wheel: { day: "20261224", earned: 2, next: "wheel:20261224:1" } });
      const late = await paid("wheel:20261224:1");
      expect(late.wheel).toMatchObject({ day: "20261224", used: 1, next: "wheel:20261224:2" });
      now = MIDNIGHT + 61 * MINUTE;
      expect(await spin("wheel:20261224:2")).toMatchObject({ ok: false, wheel: { day: "20261225", earned: 1, used: 0, next: "wheel:20261225:1" } });
      expect(await paid("wheel:20261224:1")).toMatchObject({ spin: late.spin, balance: late.balance });
    });

    it("the 7th day with a spin gives a golden one, which waits, goes before the others and is used once", async () => {
      await spinDaysBefore(6);
      await finishGames(2);
      expect((await paid("wheel:20261224:1")).wheel).toEqual(await wheel());
      expect(await wheel()).toMatchObject({ earned: 2, used: 1, next: "wheel:gold:1", goldenDays: 7, goldenReady: 1 });
      expect(await spin("wheel:20261224:2")).toMatchObject({ ok: false });
      expect(await spin("wheel:gold:2")).toMatchObject({ ok: false });
      now += 31 * DAY;
      const before = await storage.getBalance("u1");
      const golden = await paid("wheel:gold:1");
      expect(golden.spin.stops).toEqual([{ ring: expect.any(Number) }]);
      expect(golden).toMatchObject({ balance: before + golden.spin.coins, wheel: { next: null, goldenDays: 0, goldenReady: 0 } });
      expect(await paid("wheel:gold:1")).toEqual(golden);
    });

    it("a second device gets the first one's spin, wherever between its own reads that one is paid", async () => {
      // Six reads make the view and the seventh call draws the spin or looks it up; each is tried on a day of its own.
      for (let before = 1; before <= 7; before += 1, now += DAY) {
        await finishGame();
        const ref = `wheel:${utcDayKey(now)}:1`;
        const first: WheelSpinAnswer[] = [];
        const store = interrupted(storage, before, async () => first.push(await paid(ref, 1)));
        const second = await serverOn(store).spin("u1", parseRef(ref)!);
        expect(first, `before call ${before}`).toHaveLength(1);
        expect(second, `before call ${before}`).toEqual({ ok: true, answer: first[0] });
        expect(await storage.getBalance("u1")).toBe(first[0]!.balance);
      }
    });

    it("one ref sent thirty times at once over two servers is drawn and paid once, and all get the same spin", async () => {
      // The first spin of the 7th day: once it is paid a golden one is next, while the others are still on their way.
      await spinDaysBefore(6);
      await finishGame();
      for (const ref of ["wheel:20261224:1", "wheel:gold:1"]) {
        const before = await storage.getBalance("u1");
        const answers = await Promise.all(Array.from({ length: 30 }, (_, i) => paid(ref, i % 2)));
        const kept = await storage.findWheelSpin("u1", ref);
        expect(kept?.ref).toBe(ref);
        for (const { spin: answered, balance } of answers) expect([answered, balance]).toEqual([kept, before + kept!.coins]);
        expect(await storage.getBalance("u1")).toBe(before + kept!.coins);
      }
    });

    it("every ref sent at once with one spin left pays that one alone", async () => {
      await finishGames(3);
      const used = [await paid("wheel:20261224:1"), await paid("wheel:20261224:2")];
      const refs = ["wheel:20261224:1", "wheel:20261224:2", "wheel:20261224:3", "wheel:20261225:1", "wheel:20261223:1", "wheel:gold:1", "wheel:gold:2"];
      const results = await Promise.all(Array.from({ length: 35 }, async (_, i) => ({ ref: refs[i % refs.length]!, result: await spin(refs[i % refs.length]!, i % 2) })));
      const last = await storage.findWheelSpin("u1", "wheel:20261224:3");
      expect(await storage.getBalance("u1")).toBe(total([...used.map((answer) => answer.spin), last!]));
      for (const { ref, result } of results) expect(result.ok, ref).toBe(refs.indexOf(ref) < 3);
      expect(await wheel()).toMatchObject({ used: 3, next: null });
    });
  });
});
