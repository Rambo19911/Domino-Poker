import { TEAM_PRICE } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AdminAnalyticsService } from "../../src/admin/AdminAnalyticsService.js";
import type { LedgerWriteReason } from "../../src/storage/CoinStore.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { TeamStore } from "../../src/storage/TeamStore.js";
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

    /** As the first page of the panel says it. */
    const allCoins = async () => (await service.overview()).totalCoins;
    const inBanks = async () => (await service.overview()).bankCoins;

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
      expect(await allCoins()).toBe(8_000);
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
      const before = await allCoins();
      await move("ben", "signup", 5000, 3);
      await move("ann", "store_purchase", -1500, 2);
      await move("ben", "admin_adjust", -250, 1);
      await spin("ann", "spin-1", 110, 330);

      const rows = await service.coins(7);
      const net = rows.reduce((sum, row) => sum + row.inflow - row.outflow, 0);
      expect(net).toBe((await allCoins()) - before);
      expect(net).toBe(3470);
    });

    describe("what the bank of a team holds", () => {
      let teams: TeamStore;
      let teamId: string;

      /** Ann leads a team and Ben is in it; all of that was longer ago than any day that is asked for. */
      beforeEach(async () => {
        teams = new TeamStore(storage, { onlineSince: () => undefined, absentSince: () => -Infinity });
        const then = NOW - 40 * DAY_MS;
        await move("ann", "admin_adjust", TEAM_PRICE + 2_000, 40);
        await move("ben", "admin_adjust", 500, 40);
        const [name, tag] = ["Owls", "OWL"].map((text) => ({ ok: true, text, key: text }) as const);
        const answer = await teams.found({ founderId: "ann", pressId: "press", name: name!, tag: tag!, crest: "1-1-1-1-2-1-v1" }, then);
        if (typeof answer === "string") throw new Error(answer);
        teamId = answer.teamId;
        await teams.apply("ben", teamId, then);
        await teams.letIn({ leaderId: "ann", teamId, applicantId: "ben" }, then);
      });

      const deposit = (userId: string, amount: number, daysAgo = 0) => teams.deposit({ userId, teamId, pressId: `${userId}+${amount}`, amount }, NOW - daysAgo * DAY_MS);
      const give = (memberId: string, amount: number) => teams.give({ leaderId: "ann", teamId, pressId: `to ${memberId}`, memberId, amount }, NOW);

      it("is counted with all coins: a deposit leaves them as many as they were, and so do a gift and a share", async () => {
        expect(await allCoins()).toBe(2_500);
        expect(await inBanks()).toBe(0);
        await deposit("ann", 700);
        expect([await allCoins(), await inBanks()]).toEqual([2_500, 700]);
        await deposit("ben", 300);
        await give("ben", 200);
        expect(await inBanks()).toBe(800);
        expect(await teams.remove({ leaderId: "ann", teamId, memberId: "ben", reason: "x" }, NOW)).toMatchObject({ share: expect.any(Number) });
        expect(await allCoins()).toBe(2_500);
      });

      it("comes and goes on the lines of its members; what is burned with the team is gone, and in minus out still says it", async () => {
        const before = await allCoins();
        await deposit("ann", 5, 8);
        await deposit("ann", 700);
        await deposit("ben", 300);
        await give("ben", 200);
        expect(await service.coins(7)).toEqual([
          { reason: "team_deposit", inflow: 1_000, outflow: 1_000, players: 2 },
          { reason: "team_grant", inflow: 200, outflow: 200, players: 1 }
        ]);

        await teams.leave("ben", teamId, NOW);
        await teams.leave("ann", teamId, NOW);
        expect(await service.coins(7)).toContainEqual({ reason: "team_burned", inflow: 0, outflow: 805, players: 0 });
        const net = (await service.coins(30)).reduce((sum, row) => sum + row.inflow - row.outflow, 0);
        expect([net, (await allCoins()) - before]).toEqual([-805, -805]);
      });
    });
  });
});
