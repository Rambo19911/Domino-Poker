import {
  BOT_ASSISTANT_PRICE,
  STORE_CATALOG,
  SUPPORT_HUMAN_ITEM_ID,
  THEME_PRICE,
  type SeasonId,
  type StoreItem
} from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { UserRecord } from "../../src/auth/AuthStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const NOW = 5000;

/** No item on sale has these rules yet, so the tests bring their own. */
const RULED_CATALOG: readonly StoreItem[] = [
  { id: "vault.1", kind: "vault_tier", name: "Vault 1", price: 100 },
  { id: "vault.2", kind: "vault_tier", name: "Vault 2", price: 200, requires: "vault.1" },
  { id: "back.winter", kind: "tile_back", name: "Winter", price: 300, season: "winter" },
  { id: "back.old", kind: "tile_back", name: "Old", price: 400, retired: true },
  { id: "back.old-winter-2", kind: "tile_back", name: "Old Winter 2", price: 500, retired: true, season: "winter", requires: "vault.1" },
  { id: "back.winter-2", kind: "tile_back", name: "Winter 2", price: 600, season: "winter", requires: "vault.1" }
];

function user(id: string): UserRecord {
  return {
    id,
    username: id,
    usernameNorm: id.toLowerCase(),
    passwordHash: "scrypt$fake",
    avatar: "avatar-01",
    createdAt: 1000,
    updatedAt: 1000
  };
}

describe("StoreService", () => {
  let storage: SqliteStorage;
  let wallet: WalletService;
  let store: StoreService;
  let ids: number;

  beforeEach(async () => {
    storage = new SqliteStorage({ filename: ":memory:" });
    await storage.createUser(user("u1"));
    ids = 0;
    wallet = new WalletService({ coins: storage, clock: () => NOW, createId: () => `led-${++ids}` });
    store = new StoreService(wallet);
  });

  afterEach(async () => {
    await storage.close();
  });

  it("rejects an unknown item id (client cannot invent items/prices)", async () => {
    await wallet.grantSignupBonus("u1");
    expect(await store.purchase("u1", "theme.nope", NOW)).toEqual({ ok: false, reason: "unknown_item" });
  });

  it("refuses every hidden item as unknown and takes no coins", async () => {
    await wallet.grantSignupBonus("u1");
    await wallet.adminAdjust("u1", "topup", 1_000_000_000);
    const hidden = STORE_CATALOG.filter((item) => item.hidden);
    expect(hidden.length).toBeGreaterThan(0);
    for (const item of hidden) {
      expect(await store.purchase("u1", item.id, NOW), item.id).toEqual({ ok: false, reason: "unknown_item" });
    }
    expect(await storage.getBalance("u1")).toBe(1_000_005_000);
    expect(await store.listOwned("u1")).toEqual([]);
  });

  it("rejects when the balance is below the catalog price (no debit)", async () => {
    await wallet.grantSignupBonus("u1"); // 5000 < THEME_PRICE
    expect(await store.purchase("u1", "theme.bubbles", NOW)).toEqual({
      ok: false,
      reason: "insufficient",
      balance: 5000
    });
    expect(await store.listOwned("u1")).toEqual([]);
  });

  it("purchases at the catalog price, is idempotent (alreadyOwned), and lists owned", async () => {
    await wallet.grantSignupBonus("u1"); // 5000
    await wallet.adminAdjust("u1", "topup-1", 300_000); // 305000
    const expectedBalance = 305_000 - THEME_PRICE;

    const first = await store.purchase("u1", "theme.bubbles", NOW);
    expect(first).toEqual({ ok: true, alreadyOwned: false, balance: expectedBalance });

    // Atkārtots pirkums = alreadyOwned, bez dubulta debeta.
    const second = await store.purchase("u1", "theme.bubbles", NOW);
    expect(second).toEqual({ ok: true, alreadyOwned: true, balance: expectedBalance });
    expect(await storage.getBalance("u1")).toBe(expectedBalance);

    expect(await store.listOwned("u1")).toEqual(["theme.bubbles"]);
  });

  it("purchases the supportHuman bot at the catalog price, is idempotent, and lists it", async () => {
    await wallet.grantSignupBonus("u1"); // 5000
    await wallet.adminAdjust("u1", "topup-bot", BOT_ASSISTANT_PRICE); // 5_005_000

    const first = await store.purchase("u1", SUPPORT_HUMAN_ITEM_ID, NOW);
    expect(first).toEqual({ ok: true, alreadyOwned: false, balance: 5000 });

    // Atkārtots pirkums = alreadyOwned, bez dubulta debeta.
    const second = await store.purchase("u1", SUPPORT_HUMAN_ITEM_ID, NOW);
    expect(second).toEqual({ ok: true, alreadyOwned: true, balance: 5000 });

    expect(await store.listOwned("u1")).toEqual([SUPPORT_HUMAN_ITEM_ID]);
  });

  it("rejects the bot purchase when the balance is below its 5M price (no debit)", async () => {
    await wallet.grantSignupBonus("u1"); // 5000 < BOT_ASSISTANT_PRICE
    expect(await store.purchase("u1", SUPPORT_HUMAN_ITEM_ID, NOW)).toEqual({
      ok: false,
      reason: "insufficient",
      balance: 5000
    });
    expect(await store.listOwned("u1")).toEqual([]);
  });

  describe("rules of an item", () => {
    beforeEach(async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      store = new StoreService(wallet, { catalog: RULED_CATALOG });
    });

    it("refuses level 2 without level 1 and takes no coins, then sells it once level 1 is owned", async () => {
      expect(await store.purchase("u1", "vault.2", NOW)).toEqual({ ok: false, reason: "locked", requires: "vault.1" });
      expect(await storage.getBalance("u1")).toBe(5000);
      expect(await store.listOwned("u1")).toEqual([]);

      await store.purchase("u1", "vault.1", NOW);
      expect(await store.purchase("u1", "vault.2", NOW)).toEqual({ ok: true, alreadyOwned: false, balance: 4700 });
    });

    it("keeps every season closed unless told otherwise", async () => {
      expect(await store.purchase("u1", "back.winter", NOW)).toEqual({ ok: false, reason: "off_season", season: "winter" });
      expect(await storage.getBalance("u1")).toBe(5000);
    });

    it("sells a seasonal item only while its season is open at the given time", async () => {
      const isSeasonOpen = (season: SeasonId, now: number) => season === "winter" && now < 6000;
      store = new StoreService(wallet, { catalog: RULED_CATALOG, isSeasonOpen });
      expect(await store.purchase("u1", "back.winter", 6000)).toEqual({ ok: false, reason: "off_season", season: "winter" });
      expect(await store.purchase("u1", "back.winter", 5999)).toEqual({ ok: true, alreadyOwned: false, balance: 4700 });
    });

    it("refuses a retired item and takes no coins", async () => {
      expect(await store.purchase("u1", "back.old", NOW)).toEqual({ ok: false, reason: "retired" });
      expect(await storage.getBalance("u1")).toBe(5000);
    });

    it("checks retired first, then the season, then the required item", async () => {
      expect(await store.purchase("u1", "back.old-winter-2", NOW)).toMatchObject({ reason: "retired" });
      expect(await store.purchase("u1", "back.winter-2", NOW)).toMatchObject({ reason: "off_season" });
    });

    it.each(["vault.2", "back.winter", "back.old"])("answers alreadyOwned for %s once it is owned", async (itemId) => {
      await wallet.purchaseItem("u1", itemId, 1000, "store_purchase");
      expect(await store.purchase("u1", itemId, NOW)).toEqual({ ok: true, alreadyOwned: true, balance: 4000 });
      expect(await storage.getBalance("u1")).toBe(4000);
    });

    it("charges once when the same purchase arrives twice at the same time", async () => {
      const results = await Promise.all([store.purchase("u1", "vault.1", NOW), store.purchase("u1", "vault.1", NOW)]);
      expect(results).toEqual([
        { ok: true, alreadyOwned: false, balance: 4900 },
        { ok: true, alreadyOwned: true, balance: 4900 }
      ]);
      expect(await storage.getBalance("u1")).toBe(4900);
      expect(await store.listOwned("u1")).toEqual(["vault.1"]);
    });
  });
});
