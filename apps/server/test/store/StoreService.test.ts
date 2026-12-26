import {
  SEASON_SETS,
  STORE_CATALOG,
  SUPPORT_HUMAN_ITEM_ID,
  THEME_PRICE,
  type SeasonId,
  type StoreItem
} from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    // Nothing of the catalogue is hidden today.
    const hidden = STORE_CATALOG.filter((item) => item.season !== undefined).map((item) => ({ ...item, hidden: true as const }));
    expect(hidden.length).toBeGreaterThan(0);
    store = new StoreService(wallet, { catalog: hidden, isSeasonOpen: () => true });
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

  describe("the Sage", () => {
    /** The catalogue once its last two levels are ready. */
    const ALL_LEVELS = STORE_CATALOG.map(({ hidden, ...item }) => (item.kind === "bot_assistant" || hidden === undefined ? item : { ...item, hidden }));

    beforeEach(async () => {
      await wallet.grantSignupBonus("u1"); // 5000
    });

    it("is bought level by level, each once", async () => {
      await wallet.adminAdjust("u1", "topup", 3_000_000);
      expect(await store.purchase("u1", "bot.sage.the-sage", NOW)).toEqual({ ok: false, reason: "locked", requires: "bot.sage.tactician" });
      expect(await store.purchase("u1", "bot.sage.apprentice", NOW)).toEqual({ ok: true, alreadyOwned: false, balance: 2_605_000 });
      expect(await store.purchase("u1", "bot.sage.apprentice", NOW)).toEqual({ ok: true, alreadyOwned: true, balance: 2_605_000 });
      expect(await store.purchase("u1", "bot.sage.the-sage", NOW)).toEqual({ ok: false, reason: "locked", requires: "bot.sage.tactician" });
      expect(await store.purchase("u1", "bot.sage.tactician", NOW)).toEqual({ ok: true, alreadyOwned: false, balance: 1_705_000 });
      expect(await store.purchase("u1", "bot.sage.the-sage", NOW)).toEqual({ ok: true, alreadyOwned: false, balance: 5_000 });
      expect([...(await store.listOwned("u1"))].sort()).toEqual(["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage"]);
    });

    it("takes nothing when the balance is below the price", async () => {
      expect(await store.purchase("u1", "bot.sage.apprentice", NOW)).toEqual({ ok: false, reason: "insufficient", balance: 5000 });
      expect(await store.listOwned("u1")).toEqual([]);
    });

    it("is no longer sold whole", async () => {
      await wallet.adminAdjust("u1", "topup", 5_000_000);
      expect(await store.purchase("u1", SUPPORT_HUMAN_ITEM_ID, NOW)).toEqual({ ok: false, reason: "retired" });
      expect(await storage.getBalance("u1")).toBe(5_005_000);
    });

    it("costs who bought it whole nothing more, and the fourth level is open to them", async () => {
      await wallet.adminAdjust("u1", "topup", 7_500_000);
      await wallet.purchaseItem("u1", SUPPORT_HUMAN_ITEM_ID, 5_000_000, "bot_purchase");
      store = new StoreService(wallet, { catalog: ALL_LEVELS });
      for (const id of [SUPPORT_HUMAN_ITEM_ID, "bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage"]) {
        expect(await store.purchase("u1", id, NOW), id).toEqual({ ok: true, alreadyOwned: true, balance: 2_505_000 });
      }
      expect(await store.purchase("u1", "bot.sage.grandmaster-lab", NOW)).toEqual({ ok: false, reason: "locked", requires: "bot.sage.match-analyst" });
      expect(await store.purchase("u1", "bot.sage.match-analyst", NOW)).toEqual({ ok: true, alreadyOwned: false, balance: 5_000 });
      // Pages that were open before the levels came look for this id.
      expect(await store.listOwned("u1")).toContain(SUPPORT_HUMAN_ITEM_ID);
    });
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

  describe("the whole collection of a season", () => {
    const [BACK, FRAME, EMBLEM, BANNER] = SEASON_SETS.winter as [string, string, string, string];
    const PRICE: Readonly<Record<string, number>> = { [BACK]: 250_000, [FRAME]: 300_000, [EMBLEM]: 250_000, [BANNER]: 150_000 };
    const RICH = 2_000_000;
    let told: string[];

    beforeEach(async () => {
      await wallet.grantSignupBonus("u1"); // 5000
      await wallet.adminAdjust("u1", "topup", RICH - 5_000);
      told = [];
      store = new StoreService(wallet, { isSeasonOpen: (season, now) => season === "winter" && now < 6000, onPurchase: (userId) => told.push(userId) });
    });

    /** What was paid for each good, from the ledger. */
    const paid = async (): Promise<Record<string, number>> =>
      Object.fromEntries((await storage.listLedgerRows("u1", "store_purchase")).map(({ ref, delta }) => [ref, -delta]));
    const balance = () => storage.getBalance("u1");
    const buyAll = (price = 855_000) => store.purchaseSet("u1", "winter", price, NOW);
    const buyOne = (id: string) => store.purchase("u1", id, NOW);

    it("costs who has none of it a tenth less, written down good by good, and is told of once", async () => {
      expect(await buyAll()).toEqual({ ok: true, alreadyOwned: false, balance: RICH - 855_000 });
      expect(await paid()).toEqual({ [BACK]: 225_000, [FRAME]: 270_000, [EMBLEM]: 225_000, [BANNER]: 135_000 });
      expect(await balance()).toBe(RICH - 855_000);
      // With the last of them comes the season's look.
      expect([...(await store.listOwned("u1"))].sort()).toEqual([...SEASON_SETS.winter, "reward.theme.winter"].sort());
      expect(told).toEqual(["u1"]);
    });

    it("costs who has one good the full price of the other three", async () => {
      await buyOne(FRAME);
      expect(await buyAll(650_000)).toEqual({ ok: true, alreadyOwned: false, balance: RICH - 950_000 });
      expect(await paid()).toEqual(PRICE);
    });

    it.each([950_000, 854_999, 855_001, 0, -855_000])("is not sold for %i, a price that is not its own", async (price) => {
      expect(await buyAll(price)).toEqual({ ok: false, reason: "changed" });
      expect([await balance(), await paid(), told]).toEqual([RICH, {}, []]);
    });

    it("is not sold at a tenth less once one good of it is owned", async () => {
      await buyOne(BACK);
      expect(await buyAll()).toEqual({ ok: false, reason: "changed" });
      expect([await balance(), await paid()]).toEqual([RICH - 250_000, { [BACK]: 250_000 }]);
    });

    it("is sold only in its season, by the given time", async () => {
      expect(await store.purchaseSet("u1", "winter", 855_000, 6000)).toEqual({ ok: false, reason: "off_season", season: "winter" });
      expect(await store.purchaseSet("u1", "summer", 855_000, NOW)).toEqual({ ok: false, reason: "off_season", season: "summer" });
      expect([await balance(), await paid()]).toEqual([RICH, {}]);
    });

    it("says what the player has when the coins do not cover it, and takes none", async () => {
      await wallet.adminAdjust("u1", "poor", 854_999 - RICH);
      expect(await buyAll()).toEqual({ ok: false, reason: "insufficient", balance: 854_999 });
      expect([await paid(), told]).toEqual([{}, []]);
    });

    it("takes nothing from who has all of it, in any season and whatever price was sent", async () => {
      for (const id of SEASON_SETS.winter) await buyOne(id);
      told = [];
      const owned = { ok: true, alreadyOwned: true, balance: RICH - 950_000 };
      expect(await buyAll(0)).toEqual(owned);
      expect(await store.purchaseSet("u1", "winter", 855_000, 6000)).toEqual(owned);
      expect([await paid(), told]).toEqual([PRICE, []]);
    });

    it("the same request again, its first answer lost, takes nothing more and says it is owned", async () => {
      await buyAll();
      expect(await buyAll()).toEqual({ ok: true, alreadyOwned: true, balance: RICH - 855_000 });
      expect([await balance(), told]).toEqual([RICH - 855_000, ["u1"]]);
    });

    describe("when something else is bought after the look at what is owned and before the coins are taken", () => {
      /** Runs `rival` at the one moment when what the purchase knows can grow old. */
      function meanwhile(rival: () => Promise<unknown>): void {
        const look = wallet.listOwnedItems.bind(wallet);
        vi.spyOn(wallet, "listOwnedItems").mockImplementationOnce(async (userId) => {
          const owned = await look(userId);
          await rival();
          return owned;
        });
      }

      it("the same collection: paid once, and both hear that it is owned", async () => {
        meanwhile(async () => expect(await buyAll()).toMatchObject({ ok: true, alreadyOwned: false }));
        expect(await buyAll()).toEqual({ ok: true, alreadyOwned: true, balance: RICH - 855_000 });
        expect([await balance(), told]).toEqual([RICH - 855_000, ["u1"]]);
      });

      it("the same collection with the last coins: the second does not hear that it is too dear", async () => {
        await wallet.adminAdjust("u1", "poor", 855_000 - RICH);
        meanwhile(buyAll);
        expect(await buyAll()).toEqual({ ok: true, alreadyOwned: true, balance: 0 });
      });

      it.each([BACK, FRAME, EMBLEM, BANNER])("%s alone: it is paid in full, and the collection takes nothing", async (id) => {
        meanwhile(() => buyOne(id));
        expect(await buyAll()).toEqual({ ok: false, reason: "changed" });
        expect([await balance(), await paid()]).toEqual([RICH - PRICE[id]!, { [id]: PRICE[id] }]);
      });

      it("another of the missing goods, for who has one: the rest takes nothing", async () => {
        await buyOne(FRAME);
        meanwhile(() => buyOne(BANNER));
        expect(await buyAll(650_000)).toEqual({ ok: false, reason: "changed" });
        expect(await paid()).toEqual({ [FRAME]: 300_000, [BANNER]: 150_000 });
      });

      it("the collection, before one of its goods: that one is owned and takes nothing", async () => {
        meanwhile(buyAll);
        expect(await buyOne(FRAME)).toEqual({ ok: true, alreadyOwned: true, balance: RICH - 855_000 });
        expect(await balance()).toBe(RICH - 855_000);
      });

      it("something of no collection, for the coins that were needed: nothing of it is taken", async () => {
        await wallet.adminAdjust("u1", "poor", 900_000 - RICH);
        meanwhile(() => buyOne("theme.bubbles"));
        expect(await buyAll()).toEqual({ ok: false, reason: "insufficient", balance: 900_000 - THEME_PRICE });
        expect(await paid()).toEqual({});
      });
    });

    it("a crash after the coins were taken and before the answer leaves the four goods, and asking again is free", async () => {
      vi.spyOn(wallet, "purchaseItems").mockImplementationOnce(async (userId, goods) => {
        await WalletService.prototype.purchaseItems.call(wallet, userId, goods);
        throw new Error("The connection is gone.");
      });
      await expect(buyAll()).rejects.toThrow("The connection is gone.");
      expect(await buyAll()).toEqual({ ok: true, alreadyOwned: true, balance: RICH - 855_000 });
    });
  });
});
