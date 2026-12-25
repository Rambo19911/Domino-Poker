import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { StoreService, type PurchaseResult } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

const NOW = 5000;
const [SILVER, GOLD, RELIC] = ["vault.6-6.1", "vault.6-6.2", "vault.6-6.3"] as const;

type Storage = SqliteStorage | PostgresStorage;
type Open = () => Promise<{ readonly storage: Storage; readonly close: () => Promise<void> }>;

const openSqlite: Open = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, close: () => storage.close() };
};

const openPostgres: Open = async () => {
  const schema = await createTestSchema("vault");
  const storage = await PostgresStorage.open(schema.url);
  return {
    storage,
    close: async () => {
      await storage.close();
      await schema.drop();
    }
  };
};

/** SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set. */
describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("buying engravings on $name", ({ open, available }) => {
  describe.runIf(available)("with 1,000,000 coins", () => {
    let storage: Storage;
    let close: () => Promise<void>;
    let store: StoreService;

    beforeEach(async () => {
      ({ storage, close } = await open());
      await storage.createUser({ id: "u1", username: "u1", usernameNorm: "u1", passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      const wallet = new WalletService({ coins: storage, clock: () => NOW });
      // As every account has: without it the first look at the balance would pay the bonus in, and who asks late sees 5000 more.
      const bonus = await wallet.grantSignupBonus("u1");
      await wallet.adminAdjust("u1", "topup", 1_000_000 - bonus);
      store = new StoreService(wallet);
    });

    afterEach(() => close());

    const buy = (id: string): Promise<PurchaseResult> => store.purchase("u1", id, NOW);

    it("goes level by level, and a level too early costs nothing", async () => {
      expect(await buy(GOLD)).toEqual({ ok: false, reason: "locked", requires: SILVER });
      expect(await buy(SILVER)).toEqual({ ok: true, alreadyOwned: false, balance: 972_000 });
      expect(await buy(RELIC)).toEqual({ ok: false, reason: "locked", requires: GOLD });
      expect(await buy(GOLD)).toEqual({ ok: true, alreadyOwned: false, balance: 852_000 });
      expect(await buy(RELIC)).toEqual({ ok: true, alreadyOwned: false, balance: 472_000 });
      expect([...(await store.listOwned("u1"))].sort()).toEqual([SILVER, GOLD, RELIC]);
    });

    it("says the same balance to who asks again later", async () => {
      expect(await buy(SILVER)).toEqual({ ok: true, alreadyOwned: false, balance: 972_000 });
      expect(await buy(SILVER)).toEqual({ ok: true, alreadyOwned: true, balance: 972_000 });
    });

    it("charges once for the same engraving asked for many times at once", async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => buy(SILVER)));
      expect(results.filter((result) => result.ok && !result.alreadyOwned)).toHaveLength(1);
      expect(results.every((result) => result.ok && result.balance === 972_000)).toBe(true);
      expect(await storage.getBalance("u1")).toBe(972_000);
      expect(await store.listOwned("u1")).toEqual([SILVER]);
    });

    it("charges for just what is owned when the next level is asked for together with this one", async () => {
      const [silver, gold] = await Promise.all([buy(SILVER), buy(GOLD)]);
      expect(silver).toMatchObject({ ok: true, alreadyOwned: false });
      // Which one the database hears first is open: gold is either refused for nothing or paid in full.
      if (!gold.ok) expect(gold).toEqual({ ok: false, reason: "locked", requires: SILVER });
      expect(await storage.getBalance("u1")).toBe(gold.ok ? 852_000 : 972_000);
      expect([...(await store.listOwned("u1"))].sort()).toEqual(gold.ok ? [SILVER, GOLD] : [SILVER]);
    });
  });
});
