import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdminAnalyticsService } from "../../src/admin/AdminAnalyticsService.js";
import type { LedgerWriteReason } from "../../src/storage/CoinStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";

/**
 * Where coins come from and go to, read through the service from real ledger rows.
 * SQLite always runs; PostgreSQL runs when `TEST_POSTGRES_DATABASE_URL` is set.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY_MS;

type Storage = SqliteStorage | PostgresStorage;
type Open = () => Promise<{ readonly storage: Storage; readonly teardown: () => Promise<void> }>;

const openSqlite: Open = async () => {
  const storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, teardown: () => storage.close() };
};

const openPostgres: Open = async () => {
  const schema = await createTestSchema("coin_flows");
  const storage = await PostgresStorage.open(schema.url);
  return {
    storage,
    teardown: async () => {
      await storage.close();
      await schema.drop();
    }
  };
};

describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("AdminAnalyticsService.coins on $name", ({ open, available }) => {
  describe.runIf(available)("with known ledger rows", () => {
    let storage: Storage;
    let teardown: () => Promise<void>;
    let service: AdminAnalyticsService;
    let nextId: number;

    beforeEach(async () => {
      ({ storage, teardown } = await open());
      service = new AdminAnalyticsService(storage, () => NOW, { resolve: () => "LV" });
      nextId = 0;
      for (const id of ["ann", "ben"]) {
        await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      }
    });

    afterEach(() => teardown());

    async function move(userId: string, reason: LedgerWriteReason, delta: number, daysAgo: number): Promise<void> {
      nextId += 1;
      const result = await storage.applyLedger({
        id: `row-${nextId}`,
        userId,
        delta,
        reason,
        ref: `ref-${nextId}`,
        now: NOW - daysAgo * DAY_MS
      });
      expect(result.ok).toBe(true);
    }

    async function spin(userId: string, spinId: string, totalBet: number, payout: number): Promise<void> {
      await storage.settleSlotSpin({
        spinId,
        userId,
        lineBet: totalBet / 11,
        totalBet,
        payout,
        gridJson: "[]",
        winsJson: "[]",
        mathVersion: "test",
        betLedgerId: `${spinId}-bet`,
        payoutLedgerId: `${spinId}-payout`,
        now: NOW
      });
    }

    it("adds up each reason, counts an account once, and puts the largest movement first", async () => {
      await move("ann", "signup", 5000, 1);
      await move("ben", "signup", 5000, 1);
      await move("ann", "mp_entry", -100, 1);
      await move("ann", "mp_entry", -300, 0);
      await move("ann", "admin_adjust", 700, 0);
      await move("ben", "admin_adjust", -200, 0);

      expect(await service.coins(7)).toEqual([
        { reason: "signup", inflow: 10_000, outflow: 0, players: 2 },
        { reason: "admin_adjust", inflow: 700, outflow: 200, players: 2 },
        { reason: "mp_entry", inflow: 0, outflow: 400, players: 1 }
      ]);
    });

    it("shows a slots bet and its payout as two rows", async () => {
      await move("ann", "signup", 5000, 0);
      await spin("ann", "spin-1", 110, 60);
      await spin("ann", "spin-2", 110, 0);

      const rows = await service.coins(7);
      expect(rows.filter((row) => row.reason.startsWith("slot_"))).toEqual([
        { reason: "slot_bet", inflow: 0, outflow: 220, players: 1 },
        { reason: "slot_payout", inflow: 60, outflow: 0, players: 1 }
      ]);
    });

    it("shows what gifts took as coins gone, on a line of their own", async () => {
      const wallet = new WalletService({ coins: storage, clock: () => NOW });
      const gift = (uuid: string, item: string, price: number) => ({ uuid, kind: "gift", item, price, target: "room:2" }) as const;
      await move("ann", "signup", 5000, 0);
      await move("ben", "signup", 5000, 0);
      await wallet.spend("ann", gift("g1", "gift.rose", 1_500));
      await wallet.spend("ann", gift("g1", "gift.rose", 1_500));
      await wallet.spend("ben", gift("g1", "gift.espresso", 500));

      expect(await service.coins(7)).toEqual([
        { reason: "signup", inflow: 10_000, outflow: 0, players: 2 },
        { reason: "store_spend", inflow: 0, outflow: 2_000, players: 2 }
      ]);
      expect(await storage.sumCoinBalances()).toBe(8_000);
    });

    it("shows boss tickets on a line of their own, beside the gifts", async () => {
      const wallet = new WalletService({ coins: storage, clock: () => NOW });
      await move("ann", "signup", 200_000, 0);
      await wallet.spend("ann", { uuid: "g1", kind: "gift", item: "gift.rose", price: 1_500, target: "room:2" });
      await wallet.buyBossTicket("ann", { uuid: "t1", tier: "obsidian" });

      expect(await service.coins(7)).toEqual([
        { reason: "signup", inflow: 200_000, outflow: 0, players: 1 },
        { reason: "boss_ticket", inflow: 0, outflow: 100_000, players: 1 },
        { reason: "store_spend", inflow: 0, outflow: 1_500, players: 1 }
      ]);
    });

    it("counts only the days asked for", async () => {
      await move("ann", "signup", 5000, 31);
      await move("ann", "sp_reward", 40, 30);
      await move("ann", "sp_reward", 20, 7);

      expect(await service.coins(7)).toEqual([{ reason: "sp_reward", inflow: 20, outflow: 0, players: 1 }]);
      expect(await service.coins(30)).toEqual([{ reason: "sp_reward", inflow: 60, outflow: 0, players: 1 }]);
    });

    it("in minus out is exactly how much the balances changed", async () => {
      await move("ann", "signup", 5000, 40);
      const before = await storage.sumCoinBalances();
      await move("ben", "signup", 5000, 3);
      await move("ann", "store_purchase", -1500, 2);
      await move("ben", "admin_adjust", -250, 1);
      await spin("ann", "spin-1", 110, 330);

      const rows = await service.coins(7);
      const net = rows.reduce((sum, row) => sum + row.inflow - row.outflow, 0);
      expect(net).toBe((await storage.sumCoinBalances()) - before);
      expect(net).toBe(3470);
    });
  });
});
