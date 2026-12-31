import { PUZZLE_CONFIG } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ParcelService } from "../../src/parcels/ParcelService.js";
import { ProfileService } from "../../src/profile/ProfileService.js";
import { PuzzleService } from "../../src/puzzles/PuzzleService.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { DAY_MS, utcDayKey } from "../../src/time/utcDay.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { BEST, somePuzzle } from "../puzzles/somePuzzle.js";

/** What a player gets for puzzles they have answered right: no row gives it, and no later answer takes it away. */

const TITLE = "reward.title.the-solver";
const WRONG = 0;
const FIRST_DAY = Date.UTC(2027, 0, 1, 12);

const openSqlite = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("right_puzzles");
  const storage = await PostgresStorage.open(schema.url);
  const drop = async () => {
    await storage.close();
    await schema.drop();
  };
  return { storage, drop };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("what a hundred right answers bring on $name", ({ open, available }) => {
  describe.runIf(available)("from the puzzle to the look", () => {
    let storage: SqliteStorage | PostgresStorage;
    let drop: () => Promise<void>;
    let puzzles: PuzzleStore;
    let service: PuzzleService;
    let loadouts: LoadoutService;
    let store: StoreService;
    let parcels: ParcelService;
    let now: number;
    /** Who was told that a new box waits. */
    let told: string[];
    /** The looks for a new box: the answer does not wait for them. */
    let looks: Promise<void>[];

    beforeEach(async () => {
      ({ storage, drop } = await open());
      [now, told, looks] = [FIRST_DAY, [], []];
      const clock = () => now;
      const wallet = new WalletService({ coins: storage, clock });
      puzzles = new PuzzleStore(storage);
      loadouts = new LoadoutService({ store: storage, wallet, puzzles, clock });
      store = new StoreService(wallet, { puzzles });
      const profiles = new ProfileService({ store: storage, wallet, loadouts, puzzles });
      parcels = new ParcelService({ db: storage, profiles, onOpened: () => undefined, onLaid: (userId) => void told.push(userId), clock, log: (line) => void told.push(line) });
      service = new PuzzleService({ store: puzzles, clock, onTitle: (userId) => void looks.push(parcels.look(userId)) });
      for (const id of ["ann", "ben"]) await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: now, updatedAt: now });
      await puzzles.add(Array.from({ length: 120 }, (_, n) => ({ puzzle: somePuzzle(n + 1), practice: n >= 114 })), 1, 1);
    });
    afterEach(() => drop());

    /** Answers the next of the days' puzzles, three on each day. */
    async function answer(userId: string, nth: number, choice: number): Promise<void> {
      now = FIRST_DAY + Math.floor((nth - 1) / PUZZLE_CONFIG.aDay) * DAY_MS;
      const day = utcDayKey(now);
      await service.today(userId);
      expect(await service.answer(userId, { day, nth: ((nth - 1) % PUZZLE_CONFIG.aDay) + 1, choice })).toMatchObject({ day: { day } });
      await Promise.all(looks);
    }
    const rewards = async (id = "ann") => (await store.listOwned(id)).filter((item) => item.startsWith("reward."));
    const boxes = async () => (await parcels.waiting("ann")).parcels.map(({ kind, item, why }) => ({ kind, item, why }));

    it("is no title with 99, is one with 100, in a box that the page is told of, and it stays through wrong answers", async () => {
      await answer("ann", 1, WRONG);
      for (let nth = 2; nth <= PUZZLE_CONFIG.titleAt; nth += 1) await answer("ann", nth, BEST);
      expect((await puzzles.totals("ann")).right).toBe(99);
      expect([await rewards(), await boxes(), told]).toEqual([[], [], []]);
      expect(await loadouts.save("ann", { title: TITLE })).toEqual({ ok: false, error: "not_owned" });

      // What is practised is counted nowhere.
      expect(await puzzles.nextToPractise(null, utcDayKey(now))).toBeDefined();
      expect(await rewards()).toEqual([]);

      await answer("ann", 101, BEST);
      expect(told).toEqual(["ann"]);
      expect([await rewards(), await boxes()]).toEqual([[TITLE], [{ kind: "egg", item: TITLE, why: { of: "newThing" } }]]);
      expect(await loadouts.save("ann", { title: TITLE })).toMatchObject({ ok: true });

      for (const nth of [102, 103]) await answer("ann", nth, WRONG);
      expect([await rewards(), (await loadouts.view("ann")).loadout, told]).toEqual([[TITLE], { title: TITLE }, ["ann"]]);
      expect(await loadouts.listLooks(["ann"])).toEqual(new Map([["ann", { title: TITLE }]]));
      expect(await rewards("ben")).toEqual([]);
    });

    it("cannot be bought", async () => {
      await storage.applyLedger({ id: "rich", userId: "ann", delta: 100_000_000, reason: "admin_adjust", ref: "rich", now });
      expect(await store.purchase("ann", TITLE, now)).toEqual({ ok: false, reason: "unknown_item" });
    });
  });
});
