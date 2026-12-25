import { TREE_STEPS } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TreeService } from "../../src/daily/TreeService.js";
import { createUserLock } from "../../src/daily/userLock.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

const DAY = 86_400_000;
const FIRST_DAY = Date.UTC(2026, 11, 1);
const at = (day: number, time = "12:00:00"): number => Date.parse(`2026-12-01T${time}Z`) + (day - 1) * DAY;

type Storage = SqliteStorage | PostgresStorage;

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storages: [storage, storage] as readonly Storage[], drop: () => storage.close() };
};

/** Two storages on one database, as two server processes have them. */
const openPostgres = async () => {
  const schema = await createTestSchema("tree");
  const storages = [await PostgresStorage.open(schema.url), await PostgresStorage.open(schema.url)];
  const drop = async () => {
    for (const storage of storages) await storage.close();
    await schema.drop();
  };
  return { storages: storages as readonly Storage[], drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the Domino Tree on $name", ({ open, available }) => {
  describe.runIf(available)("of an account", () => {
    let now: number;
    let storage: Storage;
    let wallets: readonly WalletService[];
    let trees: readonly TreeService[];
    let drop: () => Promise<void>;
    let games = 0;

    beforeEach(async () => {
      now = at(1);
      const opened = await open();
      drop = opened.drop;
      storage = opened.storages[0]!;
      const clock = () => now;
      wallets = opened.storages.map((coins) => new WalletService({ coins, clock }));
      trees = opened.storages.map((store, i) => new TreeService({ games: store, wallet: wallets[i]!, clock, firstDay: FIRST_DAY }));
      for (const id of ["u1", "u2"]) await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    });

    afterEach(() => drop());

    /** A game that ends now. */
    const finishGame = (userId = "u1") =>
      storage.recordGameResult({ id: `g${(games += 1)}`, userId, mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now });
    const playOn = async (...days: readonly number[]) => {
      for (const day of days) {
        now = at(day);
        await finishGame();
      }
    };
    const balance = () => wallets[0]!.getBalance("u1");
    /** The account has exactly so many coins. */
    const have = async (coins: number) => {
      const more = coins - (await balance());
      if (more !== 0) await storage.applyLedger({ id: `have${(games += 1)}`, userId: "u1", delta: more, reason: "admin_adjust", ref: `have${games}`, now });
    };
    /** The tree has the step since now, however few days were played. */
    const own = async (step: number) => {
      const { price } = TREE_STEPS[step - 1]!;
      await have(price);
      await wallets[0]!.buyTreeStep("u1", step, price);
    };
    const grow = (step: number, tree = trees[0]!) => tree.grow("u1", step);
    const refused = (refusal: string) => ({ ok: false, refusal });
    const collect = async (tree = trees[0]!) => {
      const result = await tree.collect("u1");
      if (!result.ok) throw new Error(result.refusal);
      return result.answer;
    };

    it("a fruit collected at 23:59:59 is not paid again at 00:00:01, and the one before it neither", async () => {
      await own(1);
      await playOn(23, 24);
      const before = await balance();
      now = at(24, "23:59:59");
      expect(await collect()).toMatchObject({ paid: [{ day: "20261223", coins: 1_000 }, { day: "20261224", coins: 1_000 }], balance: before + 2_000 });
      now = at(25, "00:00:01");
      expect(await collect()).toMatchObject({ paid: [], balance: before + 2_000, tree: { playedToday: false, waiting: [] } });
      await finishGame();
      expect(await collect()).toMatchObject({ paid: [{ day: "20261225", coins: 1_000 }], balance: before + 3_000 });
    });

    it("pays each fruit by the step of its own day, the oldest first, and nothing for one that has fallen", async () => {
      await own(1);
      await playOn(1, 2);
      await own(2);
      await playOn(4, 9);
      await own(3);
      const before = await balance();
      now = at(40);
      expect(await collect()).toEqual({
        paid: [{ day: "20261202", coins: 3_000 }, { day: "20261204", coins: 3_000 }, { day: "20261209", coins: 6_000 }],
        balance: before + 12_000,
        tree: { step: 3, playedDays: 4, waiting: [], playedToday: false }
      });
    });

    it("grown after today's fruit was collected it gives the new amount from the next played day", async () => {
      await playOn(1, 2, 3, 4, 5, 6, 7);
      await have(TREE_STEPS[0]!.price + TREE_STEPS[1]!.price);
      // Planted after the games: a fruit for today is there at once, and none for the days before.
      expect(await grow(1)).toMatchObject({ ok: true, answer: { tree: { waiting: [{ day: "20261207", coins: 1_000 }] } } });
      expect(await collect()).toMatchObject({ paid: [{ day: "20261207", coins: 1_000 }], tree: { step: 1 } });
      expect(await grow(2)).toEqual({ ok: true, answer: { balance: 1_000, tree: { step: 2, playedDays: 7, waiting: [], playedToday: true } } });
      await playOn(8);
      expect(await collect()).toMatchObject({ paid: [{ day: "20261208", coins: 3_000 }], balance: 4_000 });
    });

    it("grows through all its steps, each in its turn, after its days and for its price", async () => {
      let played = 0;
      for (const [index, { price, days }] of TREE_STEPS.entries()) {
        const step = index + 1;
        await have(price);
        expect(await grow(step + 1), `${step + 1} before ${step}`).toEqual(refused("not_next"));
        while (played < days) {
          expect(await grow(step), `step ${step} after ${played} days`).toEqual(refused("not_enough_days"));
          await playOn((played += 1));
        }
        await have(price - 1);
        expect(await grow(step), `step ${step}, a coin short`).toEqual(refused("insufficient_coins"));
        await have(price);
        expect(await grow(step), `step ${step}`).toMatchObject({ ok: true, answer: { balance: 0, tree: { step, playedDays: days } } });
      }
      await have(9_000_000);
      expect(await grow(6)).toEqual(refused("not_next"));
      for (const step of [1, 5]) expect(await grow(step), `step ${step} again`).toMatchObject({ ok: true, answer: { balance: 9_000_000, tree: { step: 5 } } });
    });

    it("does not count a day before the first, nor another account's", async () => {
      now = FIRST_DAY - 1;
      await finishGame();
      now = FIRST_DAY;
      await finishGame("u2");
      expect(await trees[0]!.view("u1", now)).toEqual({ step: 0, playedDays: 0, waiting: [], playedToday: false });
      await finishGame();
      expect(await trees[0]!.view("u1", now)).toMatchObject({ playedDays: 1, playedToday: true });
    });

    it("is closed until its first day, and for now that day is far ahead", async () => {
      await have(100_000);
      const closed = async (tree: TreeService) => {
        expect(await tree.view("u1", now)).toBeUndefined();
        expect(await tree.collect("u1")).toEqual(refused("not_open"));
        expect(await tree.grow("u1", 1)).toEqual(refused("not_open"));
      };
      await playOn(2);
      await closed(new TreeService({ games: storage, wallet: wallets[0]!, clock: () => now }));
      now = FIRST_DAY - 1;
      await closed(trees[0]!);
      expect(await balance()).toBe(100_000);
      now = FIRST_DAY;
      expect(await grow(1)).toMatchObject({ ok: true });
    });

    it("asked by two devices at once it pays each fruit one time: the first gets all, the second the present state", async () => {
      await own(1);
      await playOn(1, 2, 3);
      const before = await balance();
      const [first, second] = await Promise.all([collect(), collect()]);
      expect(first).toMatchObject({ paid: [{ day: "20261201" }, { day: "20261202" }, { day: "20261203" }], balance: before + 3_000 });
      expect(second).toEqual({ ...first, paid: [] });
    });

    it("asked twenty times at once over two servers it takes the price once and pays each fruit once", async () => {
      await playOn(1, 2, 3);
      await have(250_000);
      const twenty = <T>(ask: (tree: TreeService) => Promise<T>) => Promise.all(Array.from({ length: 20 }, (_, i) => ask(trees[i % 2]!)));
      for (const result of await twenty((tree) => grow(1, tree))) expect(result).toMatchObject({ ok: true, answer: { balance: 150_000, tree: { step: 1 } } });
      await playOn(4);
      const answers = await twenty(collect);
      expect(answers.flatMap(({ paid }) => paid.map(({ day }) => day)).sort()).toEqual(["20261203", "20261204"]);
      expect(await balance()).toBe(152_000);
    });

    it("a crash between two fruits leaves the second one waiting, and the next request is paid it", async () => {
      await own(1);
      await playOn(1, 2);
      const before = await balance();
      const write = storage.applyLedger.bind(storage);
      vi.spyOn(storage, "applyLedger").mockImplementationOnce(write).mockRejectedValueOnce(new Error("crash"));
      const [crashed, next] = await Promise.allSettled([collect(), collect()]);
      expect(crashed.status).toBe("rejected");
      expect(next).toMatchObject({ value: { paid: [{ day: "20261202", coins: 1_000 }], balance: before + 2_000 } });
    });
  });
});

describe("the lock of an account", () => {
  it("lets work wait for all that was given before it, and never for another account's", async () => {
    const lock = createUserLock();
    const begun: string[] = [];
    let finishSecond = () => {};
    const first = lock("u1", async () => void begun.push("first"));
    const second = lock("u1", () => {
      begun.push("second");
      return new Promise<void>((resolve) => (finishSecond = resolve));
    });
    await first;
    // Later than anything the lock does once the first is done.
    await new Promise((resolve) => setImmediate(resolve));
    const third = lock("u1", async () => void begun.push("third"));
    await lock("u2", async () => void begun.push("of another"));
    expect(begun).toEqual(["first", "second", "of another"]);
    finishSecond();
    await Promise.all([second, third]);
    expect(begun).toEqual(["first", "second", "of another", "third"]);
  });
});
