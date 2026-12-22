import { BOT_ASSISTANT_PRICE, STORE_CATALOG, SUPPORT_HUMAN_ITEM_ID, THEME_PRICE } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { UserRecord } from "../../src/auth/AuthStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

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
    wallet = new WalletService({ coins: storage, clock: () => 5000, createId: () => `led-${++ids}` });
    store = new StoreService(wallet);
  });

  afterEach(async () => {
    await storage.close();
  });

  it("rejects an unknown item id (client cannot invent items/prices)", async () => {
    await wallet.grantSignupBonus("u1");
    expect(await store.purchase("u1", "theme.nope")).toEqual({ ok: false, reason: "unknown_item" });
  });

  it("refuses every hidden item as unknown and takes no coins", async () => {
    await wallet.grantSignupBonus("u1");
    await wallet.adminAdjust("u1", "topup", 1_000_000_000);
    const hidden = STORE_CATALOG.filter((item) => item.hidden);
    expect(hidden.length).toBeGreaterThan(0);
    for (const item of hidden) {
      expect(await store.purchase("u1", item.id), item.id).toEqual({ ok: false, reason: "unknown_item" });
    }
    expect(await storage.getBalance("u1")).toBe(1_000_005_000);
    expect(await store.listOwned("u1")).toEqual([]);
  });

  it("rejects when the balance is below the catalog price (no debit)", async () => {
    await wallet.grantSignupBonus("u1"); // 5000 < THEME_PRICE
    expect(await store.purchase("u1", "theme.bubbles")).toEqual({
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

    const first = await store.purchase("u1", "theme.bubbles");
    expect(first).toEqual({ ok: true, alreadyOwned: false, balance: expectedBalance });

    // Atkārtots pirkums = alreadyOwned, bez dubulta debeta.
    const second = await store.purchase("u1", "theme.bubbles");
    expect(second).toEqual({ ok: true, alreadyOwned: true, balance: expectedBalance });
    expect(await storage.getBalance("u1")).toBe(expectedBalance);

    expect(await store.listOwned("u1")).toEqual(["theme.bubbles"]);
  });

  it("purchases the supportHuman bot at the catalog price, is idempotent, and lists it", async () => {
    await wallet.grantSignupBonus("u1"); // 5000
    await wallet.adminAdjust("u1", "topup-bot", BOT_ASSISTANT_PRICE); // 5_005_000

    const first = await store.purchase("u1", SUPPORT_HUMAN_ITEM_ID);
    expect(first).toEqual({ ok: true, alreadyOwned: false, balance: 5000 });

    // Atkārtots pirkums = alreadyOwned, bez dubulta debeta.
    const second = await store.purchase("u1", SUPPORT_HUMAN_ITEM_ID);
    expect(second).toEqual({ ok: true, alreadyOwned: true, balance: 5000 });

    expect(await store.listOwned("u1")).toEqual([SUPPORT_HUMAN_ITEM_ID]);
  });

  it("rejects the bot purchase when the balance is below its 5M price (no debit)", async () => {
    await wallet.grantSignupBonus("u1"); // 5000 < BOT_ASSISTANT_PRICE
    expect(await store.purchase("u1", SUPPORT_HUMAN_ITEM_ID)).toEqual({
      ok: false,
      reason: "insufficient",
      balance: 5000
    });
    expect(await store.listOwned("u1")).toEqual([]);
  });
});
