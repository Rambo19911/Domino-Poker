import type { AddressInfo } from "node:net";

import { isSeasonOpen, SEASON_SETS, STORE_CATALOG, THEME_PRICE, type StoreItem } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createAuthHandler } from "../../src/http/authRoutes.js";
import { createStoreHandler } from "../../src/http/storeRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const ORIGIN = "http://localhost:3000";

/** An item for each rule of a sale, cheap enough for a new account. */
const RULED_ITEMS: readonly StoreItem[] = [
  { id: "vault.1", kind: "vault_tier", name: "Vault 1", price: 100 },
  { id: "vault.2", kind: "vault_tier", name: "Vault 2", price: 200, requires: "vault.1" },
  { id: "back.winter", kind: "tile_back", name: "Winter", price: 300, season: "winter" },
  { id: "back.old", kind: "tile_back", name: "Old", price: 400, retired: true }
];

describe("Store HTTP routes (integration)", () => {
  let storage: SqliteStorage;
  let wallet: WalletService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let now: number;

  beforeEach(async () => {
    now = Date.UTC(2026, 6, 15);
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    const auth = new AuthService({ store: storage, clock });
    wallet = new WalletService({ coins: storage, clock });
    const store = new StoreService(wallet, { catalog: [...STORE_CATALOG, ...RULED_ITEMS], isSeasonOpen, onPurchase: (userId) => loadouts.forget(userId) });
    const loadouts = new LoadoutService({ store: storage, wallet, clock });
    server = createHealthHttpServer({
      apiHandlers: [
        createStoreHandler({ auth, store, loadouts, webOrigins: [ORIGIN], clock, dev: true }),
        createAuthHandler({ auth, wallet, webOrigins: [ORIGIN], clock, dev: true, trustProxy: false })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    await storage.close();
  });

  function post(path: string, body: unknown, token?: string): Promise<Response> {
    return send("POST", path, body, token);
  }

  function put(path: string, body: unknown, token?: string): Promise<Response> {
    return send("PUT", path, body, token);
  }

  function send(method: string, path: string, body: unknown, token?: string): Promise<Response> {
    return fetch(`${base}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body)
    });
  }

  function get(path: string, token?: string): Promise<Response> {
    return fetch(`${base}${path}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {}
    });
  }

  async function registerUser(username: string): Promise<{ token: string; id: string }> {
    const res = await post("/auth/register", {
      username,
      password: "secret123",
      email: `${username.toLowerCase()}@x.co`
    });
    const body = (await res.json()) as { token: string; user: { id: string } };
    return { token: body.token, id: body.user.id };
  }

  it("rejects buy and owned for anonymous users (401)", async () => {
    expect((await post("/store/buy", { itemId: "theme.bubbles" })).status).toBe(401);
    expect((await get("/store/owned")).status).toBe(401);
  });

  it("rejects an unknown item id (400)", async () => {
    const { token } = await registerUser("Alice");
    const res = await post("/store/buy", { itemId: "theme.nope" }, token);
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: string }).toEqual({ error: "unknown_item" });
  });

  it("returns 402 when the balance is below the catalog price", async () => {
    const { token } = await registerUser("Bob"); // 5000 signup < THEME_PRICE
    const res = await post("/store/buy", { itemId: "theme.bubbles" }, token);
    expect(res.status).toBe(402);
    expect((await res.json()) as { error: string; balance: number }).toEqual({
      error: "insufficient_coins",
      balance: 5000
    });
  });

  it("buys after a top-up, lists owned, and is idempotent on re-buy", async () => {
    const { token, id } = await registerUser("Carol");
    await wallet.adminAdjust(id, "topup-1", 300_000); // 305000 (in-process, kā admin korekcija)
    const expectedBalance = 305_000 - THEME_PRICE;

    const buy = await post("/store/buy", { itemId: "theme.bubbles" }, token);
    expect(buy.status).toBe(200);
    expect((await buy.json()) as unknown).toEqual({
      owned: true,
      alreadyOwned: false,
      balance: expectedBalance
    });

    const owned = await get("/store/owned", token);
    expect(owned.status).toBe(200);
    expect((await owned.json()) as { owned: string[] }).toMatchObject({ owned: ["theme.bubbles"] });

    // Atkārtots pirkums = alreadyOwned, bez dubulta debeta.
    const rebuy = await post("/store/buy", { itemId: "theme.bubbles" }, token);
    expect(rebuy.status).toBe(200);
    expect((await rebuy.json()) as { alreadyOwned: boolean; balance: number }).toMatchObject({
      alreadyOwned: true,
      balance: expectedBalance
    });
  });

  it.each([
    ["vault.2", { error: "locked", requires: "vault.1" }],
    ["back.winter", { error: "off_season", season: "winter" }],
    ["back.old", { error: "retired" }]
  ])("refuses %s with 409 and takes no coins", async (itemId, answer) => {
    const { token, id } = await registerUser("Dave");
    const res = await post("/store/buy", { itemId }, token);
    expect(res.status).toBe(409);
    expect((await res.json()) as unknown).toEqual(answer);
    expect(await wallet.getBalance(id)).toBe(5000);
  });

  it("says which season it is, until when and what time it is, and sells by the same clock to the millisecond", async () => {
    const spring = Date.UTC(2028, 2, 1);
    now = spring - 1; // the 29th of February
    const { token, id } = await registerUser("Fay");
    await wallet.adminAdjust(id, "topup", 1_000_000);
    const season = async () => (await (await get("/store/owned", token)).json()) as unknown;
    const buy = async (itemId: string) => {
      const res = await post("/store/buy", { itemId }, token);
      return [res.status, await res.json()];
    };

    expect(await season()).toEqual({ owned: [], season: "winter", seasonEndsAt: spring, serverNow: now });
    expect(await buy("back.emerald-scales")).toEqual([409, { error: "off_season", season: "spring" }]);
    expect(await buy("back.sapphire-frost")).toEqual([200, { owned: true, alreadyOwned: false, balance: 755_000 }]);

    now = spring;
    expect(await season()).toEqual({ owned: ["back.sapphire-frost"], season: "spring", seasonEndsAt: Date.UTC(2028, 5, 1), serverNow: now });
    expect(await buy("frame.sapphire-frost")).toEqual([409, { error: "off_season", season: "winter" }]);
    expect(await wallet.getBalance(id)).toBe(755_000);

    // What was bought in winter is worn in spring.
    const worn = await put("/store/loadout", { loadout: { back: "back.sapphire-frost" } }, token);
    expect([worn.status, await worn.json()]).toEqual([200, { loadout: { back: "back.sapphire-frost" }, public: { back: "back.sapphire-frost" }, saved: true }]);
  });

  describe("/store/buy-set", () => {
    // The clock stands in July.
    const SUMMER = { season: "summer", price: 855_000 };
    async function registerRich(username: string): Promise<{ token: string; id: string }> {
      const account = await registerUser(username); // 5000
      await wallet.adminAdjust(account.id, "topup", 995_000);
      return account;
    }
    const buySet = async (body: unknown, token?: string): Promise<[number, unknown]> => {
      const res = await post("/store/buy-set", body, token);
      return [res.status, await res.json()];
    };

    it("sells the whole collection for the price sent with it, once, however often it is asked for", async () => {
      const { token, id } = await registerRich("Kate");
      expect(await buySet(SUMMER, token)).toEqual([200, { owned: true, alreadyOwned: false, balance: 145_000 }]);
      expect(await buySet(SUMMER, token)).toEqual([200, { owned: true, alreadyOwned: true, balance: 145_000 }]);
      expect(await wallet.getBalance(id)).toBe(145_000);
      const { owned } = (await (await get("/store/owned", token)).json()) as { owned: string[] };
      // Once the season's look is ready it comes with them.
      expect(owned.filter((id) => !id.startsWith("reward.theme.")).sort()).toEqual([...SEASON_SETS.summer].sort());
      // The good is known as owned at once, so it can be worn.
      expect((await put("/store/loadout", { loadout: { back: "back.golden-sunburst" } }, token)).status).toBe(200);
    });

    it("says 402 with the balance when the coins do not cover it", async () => {
      const { token } = await registerUser("Liam");
      expect(await buySet(SUMMER, token)).toEqual([402, { error: "insufficient_coins", balance: 5_000 }]);
    });

    it("says 409 for another season's collection, and when the price is no longer the one on the button", async () => {
      const { token, id } = await registerRich("Mona");
      expect(await buySet({ season: "winter", price: 855_000 }, token)).toEqual([409, { error: "off_season", season: "winter" }]);
      expect((await post("/store/buy", { itemId: "banner.eclipse" }, token)).status).toBe(200);
      expect(await buySet(SUMMER, token)).toEqual([409, { error: "changed" }]);
      expect(await wallet.getBalance(id)).toBe(850_000);
      expect(await buySet({ season: "summer", price: 800_000 }, token)).toEqual([200, { owned: true, alreadyOwned: false, balance: 50_000 }]);
    });

    it.each([
      ["an unknown season", { season: "monsoon", price: 855_000 }],
      ["a word every object knows", { season: "constructor", price: 855_000 }],
      ["no season", { price: 855_000 }],
      ["a price that is no whole number", { season: "summer", price: 855_000.5 }],
      ["a price in words", { season: "summer", price: "855000" }],
      ["no price", { season: "summer" }],
      ["no object", null]
    ])("refuses %s with 400 and takes nothing", async (_what, body) => {
      const { token, id } = await registerRich("Nora");
      expect(await buySet(body, token)).toEqual([400, { error: "invalid_input" }]);
      expect(await wallet.getBalance(id)).toBe(1_000_000);
    });

    it("is not for a guest (401)", async () => {
      expect(await buySet(SUMMER)).toEqual([401, { error: "unauthorized" }]);
    });

    it("counts as one purchase of the 200 an hour", async () => {
      const { token } = await registerUser("Omar");
      for (let sent = 1; sent < 200; sent++) await post("/store/buy", { itemId: "vault.1" }, token);
      expect((await buySet(SUMMER, token))[0]).toBe(402);
      expect(await buySet(SUMMER, token)).toEqual([429, { error: "rate_limited" }]);
      expect((await post("/store/buy", { itemId: "vault.1" }, token)).status).toBe(429);
    });
  });

  it("shows a bought engraving in the player's look at once, and the next level in its place", async () => {
    const { token, id } = await registerUser("Ivy");
    await wallet.adminAdjust(id, "topup", 1_000_000);
    const vault = async (): Promise<string | undefined> =>
      ((await (await get("/store/loadout", token)).json()) as { public: { vault?: string } }).public.vault;
    expect(await vault()).toBeUndefined();

    expect((await post("/store/buy", { itemId: "vault.0-0.1" }, token)).status).toBe(200);
    expect(await vault()).toBe("1" + "0".repeat(27));

    const early = await post("/store/buy", { itemId: "vault.0-0.3" }, token);
    expect(early.status).toBe(409);
    expect(await early.json()).toEqual({ error: "locked", requires: "vault.0-0.2" });
    expect(await vault()).toBe("1" + "0".repeat(27));

    expect((await post("/store/buy", { itemId: "vault.0-0.2" }, token)).status).toBe(200);
    expect(await vault()).toBe("2" + "0".repeat(27));
  });

  it("lets a player send 200 purchases an hour and refuses the next one", async () => {
    const { token } = await registerUser("Erin");
    for (let sent = 1; sent <= 200; sent++) {
      expect((await post("/store/buy", { itemId: "vault.1" }, token)).status, `purchase ${sent}`).toBe(200);
    }
    expect((await post("/store/buy", { itemId: "vault.1" }, token)).status).toBe(429);
  });

  async function registerOwner(username: string, ...items: string[]): Promise<string> {
    const { token, id } = await registerUser(username);
    for (const item of items) await wallet.purchaseItem(id, item, 1, "store_purchase");
    return token;
  }

  it("gives the reward of a set with the last tile bought: it is owned and worn at once, and is not for sale", async () => {
    const TITLE = "reward.title.lord-of-doubles";
    const DOUBLES = ["0-0", "1-1", "2-2", "3-3", "4-4", "5-5"].flatMap((tile) => [`vault.${tile}.1`, `vault.${tile}.2`]);
    const token = await registerOwner("Judy", ...DOUBLES, "vault.6-6.1");
    const { user } = (await (await get("/auth/me", token)).json()) as { user: { id: string } };
    await wallet.adminAdjust(user.id, "topup", 1_000_000);
    const owned = async (): Promise<string[]> => ((await (await get("/store/owned", token)).json()) as { owned: string[] }).owned;

    const buy = await post("/store/buy", { itemId: TITLE }, token);
    expect([buy.status, await buy.json()]).toEqual([400, { error: "unknown_item" }]);
    expect(await owned()).not.toContain(TITLE);
    const early = await put("/store/loadout", { loadout: { title: TITLE } }, token);
    expect([early.status, await early.json()]).toEqual([400, { error: "not_owned" }]);

    expect((await post("/store/buy", { itemId: "vault.6-6.2" }, token)).status).toBe(200);
    expect(await owned()).toContain(TITLE);
    const worn = await put("/store/loadout", { loadout: { title: TITLE } }, token);
    expect(worn.status).toBe(200);
    expect(await worn.json()).toMatchObject({ loadout: { title: TITLE }, public: { title: TITLE } });
    // Not among what was bought, which is all that is stored.
    expect(await wallet.listOwnedItems(user.id)).not.toContain(TITLE);
    expect((await post("/store/buy", { itemId: TITLE }, token)).status).toBe(400);
  });

  describe("/store/loadout", () => {
    const FRAME = "frame.gold-casino";
    const THEME = "theme.bubbles";

    it("is only for a signed-in player (401)", async () => {
      expect((await get("/store/loadout")).status).toBe(401);
      expect((await put("/store/loadout", { loadout: {} })).status).toBe(401);
    });

    it("gives two devices of one account the same choice", async () => {
      const phone = await registerOwner("Fred", FRAME, THEME);
      const login = await post("/auth/login", { username: "Fred", password: "secret123" });
      const { token: laptop } = (await login.json()) as { token: string };
      expect(laptop).not.toBe(phone);
      const before = await get("/store/loadout", laptop);
      expect(before.status).toBe(200);
      expect(await before.json()).toEqual({ loadout: {}, public: {}, saved: false });

      const answer = { loadout: { frame: FRAME, theme: THEME }, public: { frame: FRAME }, saved: true };
      const saved = await put("/store/loadout", { loadout: { frame: FRAME, theme: THEME } }, phone);
      expect(saved.status).toBe(200);
      expect(await saved.json()).toEqual(answer);
      expect(await (await get("/store/loadout", laptop)).json()).toEqual(answer);
    });

    it.each([
      ["an item not owned", { loadout: { title: "title.night-owl" } }, "not_owned"],
      ["an item of another place", { loadout: { back: FRAME } }, "wrong_item"],
      ["an unknown item", { loadout: { frame: "frame.nope" } }, "wrong_item"],
      ["the vault", { loadout: { vault: "3".repeat(28) } }, "unknown_field"],
      ["no choice", {}, "not_an_object"],
      ["a body that is not an object", null, "not_an_object"]
    ])("refuses %s with 400 and changes nothing", async (_case, body, error) => {
      const token = await registerOwner("Gina", FRAME);
      await put("/store/loadout", { loadout: { frame: FRAME } }, token);
      const res = await put("/store/loadout", body, token);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error });
      expect(await (await get("/store/loadout", token)).json()).toMatchObject({ loadout: { frame: FRAME } });
    });

    it("takes 120 choices an hour and refuses the next one", async () => {
      const token = await registerOwner("Hugo");
      for (let sent = 1; sent <= 120; sent++) {
        expect((await put("/store/loadout", { loadout: {} }, token)).status, `choice ${sent}`).toBe(200);
      }
      expect((await put("/store/loadout", { loadout: {} }, token)).status).toBe(429);
      expect((await get("/store/loadout", token)).status).toBe(200);
    });

    it("lets a browser on another origin send PUT", async () => {
      const res = await fetch(`${base}/store/loadout`, { method: "OPTIONS", headers: { origin: ORIGIN } });
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-methods")).toContain("PUT");
    });
  });
});
