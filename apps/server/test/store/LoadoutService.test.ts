import { getFullSet, tileKey } from "@domino-poker/core";
import { SEASON_LOOKS, SEASON_SETS, type WornCrest } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import type { LoadoutStore } from "../../src/storage/LoadoutStore.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const STEEL = "frame.brushed-steel";
const GOLD = "frame.gold-casino";
const BUBBLES = "theme.bubbles";

describe("LoadoutService", () => {
  /** What the database holds. A test that writes here goes behind the service's back, like another server would. */
  let rows: Map<string, unknown>;
  let owned: string[];
  let now: number;
  /** Runs before each read answers with what it has already found. */
  let beforeAnswer: () => Promise<void>;
  let loadouts: LoadoutService;
  /** Of the team each account is in now. */
  let crests: Map<string, WornCrest>;
  /** How often the database was asked for a choice. */
  let reads: number;
  /** That of the crystal of the player's team; undefined: they are in none. */
  let level: number | undefined;

  beforeEach(() => {
    rows = new Map();
    crests = new Map();
    level = undefined;
    reads = 0;
    owned = [STEEL, GOLD, BUBBLES];
    now = 1_000;
    beforeAnswer = async () => undefined;
    const store: LoadoutStore = {
      getLoadout: async (userId) => {
        reads += 1;
        const found = rows.get(userId);
        await beforeAnswer();
        return found;
      },
      putLoadout: async (userId, loadout) => void rows.set(userId, loadout)
    };
    loadouts = new LoadoutService({ store, wallet: { listOwnedItems: async () => owned, bossPoints: async () => 0 }, teams: { factsOf: async () => (level === undefined ? undefined : { team: "Night Owls", level }) }, crestOf: (userId) => crests.get(userId), clock: () => now });
  });

  it("puts the crest of the player's team on every look of theirs, the one of now also on a look that is remembered", async () => {
    const crest = { code: "3-7-12-4-11-2-v1", setting: 5 } as const;
    crests.set("u1", crest);
    expect(await loadouts.save("u1", { frame: STEEL })).toMatchObject({ view: { loadout: { frame: STEEL }, public: { frame: STEEL, crest } } });
    expect((await loadouts.view("u1")).public).toEqual({ frame: STEEL, crest });
    expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL, crest });
    expect(await loadouts.resolvePublicLoadout("u2")).toEqual({});
    const before = reads;
    crests.set("u1", { ...crest, setting: 10 });
    expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL, crest: { ...crest, setting: 10 } });
    crests.delete("u1");
    expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL });
    expect(reads).toBe(before);
    // A row of a list draws none.
    crests.set("u1", crest);
    expect((await loadouts.listLooks(["u1"])).get("u1")).toEqual({ frame: STEEL });
  });

  it("does not let a player choose a crest: it is their team's", async () => {
    expect(await loadouts.save("u1", { frame: STEEL, crest: { code: "3-7-12-4-11-2-v1", setting: 20 } })).toMatchObject({ ok: false });
    expect(await loadouts.view("u1")).toEqual({ loadout: {}, public: {}, saved: false });
  });

  it("tells a player who never chose from one who chose the standard look", async () => {
    expect(await loadouts.view("u1")).toEqual({ loadout: {}, public: {}, saved: false });
    expect(await loadouts.save("u1", {})).toEqual({ ok: true, view: { loadout: {}, public: {}, saved: true } });
    expect(await loadouts.view("u1")).toEqual({ loadout: {}, public: {}, saved: true });
  });

  it("replaces the whole choice, and shows the others only the public part and the vault", async () => {
    owned.push("vault.0-0.1");
    await loadouts.save("u1", { frame: STEEL });
    await loadouts.save("u1", { theme: BUBBLES });
    const vault = expect.stringMatching(/^[01]{28}$/);
    expect(await loadouts.view("u1")).toEqual({ loadout: { theme: BUBBLES }, public: { vault }, saved: true });
    await loadouts.save("u1", { frame: GOLD, theme: BUBBLES });
    expect(await loadouts.view("u1")).toEqual({
      loadout: { frame: GOLD, theme: BUBBLES },
      public: { frame: GOLD, vault },
      saved: true
    });
    expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: GOLD, vault });
  });

  it("leaves out a stored item the player no longer owns", async () => {
    await loadouts.save("u1", { frame: STEEL, theme: BUBBLES });
    owned = [BUBBLES];
    expect(await loadouts.view("u1")).toEqual({ loadout: { theme: BUBBLES }, public: {}, saved: true });
  });

  it("lets a player wear, and shows the others, the back of a vault that is all relic, while it is so", async () => {
    const MASTER = "reward.back.master-vault";
    expect(await loadouts.save("u1", { back: MASTER })).toEqual({ ok: false, error: "not_owned" });
    owned = getFullSet().flatMap((tile) => [1, 2, 3].map((level) => `vault.${tileKey(tile)}.${level}`));
    expect(await loadouts.save("u1", { back: MASTER })).toMatchObject({ ok: true });
    expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ back: MASTER, vault: "3".repeat(28) });
    owned = owned.filter((id) => id !== "vault.6-6.3");
    expect(await loadouts.view("u1")).toMatchObject({ loadout: {} });
  });

  it.each(["winter", "spring", "summer", "autumn"] as const)("lets the owner of the whole collection of the %s wear its look, and nobody before it is ready", async (season) => {
    const theme = `reward.theme.${season}`;
    const [first, ...others] = SEASON_SETS[season];
    rows.set("u1", { theme });
    owned = others;
    expect(await loadouts.view("u1")).toMatchObject({ loadout: {} });
    rows.clear();
    expect(await loadouts.save("u1", { theme })).toEqual({ ok: false, error: "not_owned" });
    rows.set("u1", { theme });
    owned = [first!, ...others];
    const ready = SEASON_LOOKS.includes(season);
    expect((await loadouts.view("u1")).loadout).toEqual(ready ? { theme } : {});
    expect(await loadouts.save("u1", { theme })).toMatchObject(ready ? { ok: true } : { ok: false, error: "not_owned" });
  });

  it("lets a member of a team whose crystal has reached level 29 wear Crystal Cave; who leaves has the standard look, and back in such a team the Cave again", async () => {
    const theme = "reward.theme.crystal-cave";
    owned.push("theme.rain");
    await loadouts.save("u1", { theme: "theme.rain" });
    level = 28;
    expect(await loadouts.save("u1", { theme })).toEqual({ ok: false, error: "not_owned" });
    level = 29;
    expect(await loadouts.save("u1", { frame: STEEL, theme })).toMatchObject({ ok: true, view: { loadout: { frame: STEEL, theme } } });
    level = undefined;
    expect((await loadouts.view("u1")).loadout).toEqual({ frame: STEEL });
    level = 30;
    expect((await loadouts.view("u1")).loadout).toEqual({ frame: STEEL, theme });
  });

  it("stores nothing of a choice with one bad field", async () => {
    await loadouts.save("u1", { frame: STEEL });
    expect(await loadouts.save("u1", { frame: GOLD, back: "back.obsidian-hex" })).toEqual({ ok: false, error: "not_owned" });
    expect(await loadouts.view("u1")).toMatchObject({ loadout: { frame: STEEL } });
  });

  it("saves another choice of who has lost a thing they wear, without that thing, and asks what they wore only then", async () => {
    await loadouts.save("u1", { frame: GOLD });
    owned = [STEEL, BUBBLES];
    reads = 0;
    expect(await loadouts.save("u1", { frame: GOLD, theme: BUBBLES })).toMatchObject({ ok: true, view: { loadout: { theme: BUBBLES }, public: {} } });
    expect([rows.get("u1"), reads]).toEqual([{ theme: BUBBLES }, 1]);
    expect(await loadouts.save("u1", { frame: GOLD })).toEqual({ ok: false, error: "not_owned" });
    expect(rows.get("u1")).toEqual({ theme: BUBBLES });
    reads = 0;
    expect(await loadouts.save("u1", { frame: STEEL })).toMatchObject({ ok: true });
    expect(reads).toBe(0);
  });

  it("gives back what the tables answer, for who waits until they have the new look", async () => {
    const told = new LoadoutService({ store: { getLoadout: async () => undefined, putLoadout: async () => undefined }, wallet: { listOwnedItems: async () => owned, bossPoints: async () => 0 }, clock: () => now, onChange: async (userId) => `${userId} is redrawn` });
    expect(await told.forget("u1")).toBe("u1 is redrawn");
  });

  describe("the remembered public look", () => {
    beforeEach(async () => {
      rows.set("u1", { frame: STEEL });
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL });
      rows.set("u1", { frame: GOLD });
    });

    it("is kept for 60 seconds and then read again", async () => {
      now += 59_999;
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL });
      now += 1;
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: GOLD });
    });

    it("is dropped by a new choice, for that player only", async () => {
      await loadouts.resolvePublicLoadout("u2");
      rows.set("u2", { frame: GOLD });
      await loadouts.save("u1", {});
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({});
      expect(await loadouts.resolvePublicLoadout("u2")).toEqual({});
    });

    it("is not dropped by a refused choice", async () => {
      await loadouts.save("u1", { frame: "nope" });
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL });
    });

    it("is kept for 5000 players, the oldest going first", async () => {
      for (let i = 2; i <= 5_000; i++) await loadouts.resolvePublicLoadout(`u${i}`);
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL });
      rows.set("u2", { frame: GOLD });
      await loadouts.resolvePublicLoadout("u5001");
      expect(await loadouts.resolvePublicLoadout("u2")).toEqual({});
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: GOLD });
    });
  });

  it("does not remember the old look when a read that began before a new choice ends after it", async () => {
    rows.set("u1", { frame: STEEL });
    let answer = (): void => undefined;
    beforeAnswer = () => new Promise<void>((resolve) => (answer = resolve));
    const early = loadouts.resolvePublicLoadout("u1");
    beforeAnswer = async () => undefined;

    await loadouts.save("u1", { frame: GOLD });
    answer();
    expect(await early).toEqual({ frame: STEEL });

    expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: GOLD });
  });

  it("does not remember a read that failed", async () => {
    rows.set("u1", { frame: STEEL });
    beforeAnswer = async () => Promise.reject(new Error("database is away"));
    await expect(loadouts.resolvePublicLoadout("u1")).rejects.toThrow("database is away");
    beforeAnswer = async () => undefined;
    expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ frame: STEEL });
  });
});

describe("the looks of a list", () => {
  const TITLE = "title.night-owl";
  let reading: number;
  let mostAtOnce: number;
  let reads: number;
  let broken: (userId: string) => boolean;
  let loadouts: LoadoutService;

  beforeEach(() => {
    reading = mostAtOnce = reads = 0;
    broken = () => false;
    const store: LoadoutStore = {
      getLoadout: async (userId) => {
        reads += 1;
        reading += 1;
        mostAtOnce = Math.max(mostAtOnce, reading);
        await Promise.resolve();
        reading -= 1;
        if (broken(userId)) throw new Error("database is away");
        return { frame: STEEL, title: TITLE, back: "back.obsidian-hex", theme: BUBBLES };
      },
      putLoadout: async () => undefined
    };
    loadouts = new LoadoutService({ store, wallet: { listOwnedItems: async (userId) => (userId === "poor" ? [] : [STEEL, TITLE, "back.obsidian-hex", BUBBLES]), bossPoints: async () => 0 }, clock: () => 1 });
  });

  afterEach(() => vi.restoreAllMocks());

  it("are the frame, the title and the plate of each account that still owns them", async () => {
    expect(Object.fromEntries(await loadouts.listLooks(["u1", "poor"]))).toEqual({ u1: { frame: STEEL, title: TITLE }, poor: {} });
    expect((await loadouts.listLooks([])).size).toBe(0);
  });

  it("are read a few at a time, and from memory when the list is asked for again", async () => {
    const leaders = Array.from({ length: 100 }, (_, i) => `u${i}`);
    expect((await loadouts.listLooks(leaders)).size).toBe(100);
    expect(mostAtOnce).toBeLessThanOrEqual(4);
    await loadouts.listLooks(leaders);
    expect(reads).toBe(100);
  });

  it("leave out one that cannot be read, and never fail", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    broken = (userId) => userId === "u2";
    expect([...(await loadouts.listLooks(["u1", "u2", "u3"])).keys()].sort()).toEqual(["u1", "u3"]);
    broken = () => true;
    expect((await loadouts.listLooks(["u4", "u5"])).size).toBe(0);
    expect(said).toHaveBeenCalledTimes(2);
  });
});

describe("what a look costs the database", () => {
  const HOST = "reward.title.the-host";
  /** Who was asked about, by the question. */
  let asked: { owned: string[]; bossPoints: string[]; friendsPlayed: string[] };
  let worn: Record<string, string>;
  let loadouts: LoadoutService;

  beforeEach(() => {
    asked = { owned: [], bossPoints: [], friendsPlayed: [] };
    loadouts = new LoadoutService({
      store: { getLoadout: async (userId) => worn[userId] && { frame: STEEL, title: worn[userId] }, putLoadout: async () => undefined },
      wallet: {
        listOwnedItems: async (userId) => (asked.owned.push(userId), [STEEL, "title.night-owl"]),
        bossPoints: async (userId) => (asked.bossPoints.push(userId), 0)
      },
      referrals: { friendsPlayed: async (userId) => (asked.friendsPlayed.push(userId), userId === "ann" ? 3 : 2) },
      clock: () => 1
    });
  });

  it("in a list, asks what they have done only of those who wear what is earned by it, and shows it on none who has not", async () => {
    worn = { ann: HOST, ben: "title.night-owl", cid: HOST };
    expect(Object.fromEntries(await loadouts.listLooks(["ann", "ben", "cid", "dan"]))).toEqual({ ann: { frame: STEEL, title: HOST }, ben: { frame: STEEL, title: "title.night-owl" }, cid: { frame: STEEL }, dan: {} });
    expect(asked).toEqual({ owned: ["ann", "ben", "cid", "dan"], bossPoints: ["ann", "cid"], friendsPlayed: ["ann", "cid"] });
  });

  it("asks nothing of what the one who asks for the look knows already", async () => {
    worn = { ann: HOST };
    expect((await loadouts.view("ann", [STEEL, HOST])).loadout).toEqual({ frame: STEEL, title: HOST });
    expect((await loadouts.view("ann", [STEEL])).loadout).toEqual({ frame: STEEL });
    expect(asked).toEqual({ owned: [], bossPoints: [], friendsPlayed: [] });
  });
});

describe("a purchase and the remembered look", () => {
  it("shows a new engraving at once", async () => {
    const storage = new SqliteStorage({ filename: ":memory:" });
    try {
      await storage.createUser({ id: "u1", username: "u1", usernameNorm: "u1", passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      const wallet = new WalletService({ coins: storage, clock: () => 1 });
      await wallet.grantSignupBonus("u1");
      const loadouts = new LoadoutService({ store: storage, wallet, clock: () => 1 });
      const store = new StoreService(wallet, {
        catalog: [{ id: "vault.0-0.1", kind: "vault_tier", name: "Silver 0-0", price: 100 }],
        onPurchase: (userId) => loadouts.forget(userId)
      });
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({});
      expect(await store.purchase("u1", "vault.0-0.1", 1)).toMatchObject({ ok: true });
      expect(await loadouts.resolvePublicLoadout("u1")).toEqual({ vault: expect.stringMatching(/^[01]{28}$/) });
    } finally {
      await storage.close();
    }
  });
});
