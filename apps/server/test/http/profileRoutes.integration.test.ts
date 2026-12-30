import type { AddressInfo } from "node:net";

import { publicProfileSchema, SUPPORT_HUMAN_ITEM_ID } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createProfileHandler } from "../../src/http/profileRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { ProfileService } from "../../src/profile/ProfileService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const START = 1_766_400_000_000;
const WINDOW_MS = 15 * 60 * 1000;
const NOT_FOUND = { status: 404, body: '{"error":"not_found"}' };
const FRAME = "frame.gold-casino";

interface Player {
  readonly id: string;
  readonly key: string;
  readonly token: string;
}

describe("Profile HTTP routes (integration)", () => {
  let now: number;
  let storage: SqliteStorage;
  let auth: AuthService;
  let wallet: WalletService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let marta: Player;
  let peteris: Player;

  beforeEach(async () => {
    now = START;
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    wallet = new WalletService({ coins: storage, clock });
    const loadouts = new LoadoutService({ store: storage, wallet, clock });
    const profiles = new ProfileService({ store: storage, wallet, loadouts });
    server = createHealthHttpServer({
      apiHandlers: [createProfileHandler({ auth, profiles, webOrigins: [], clock, dev: true, trustProxy: true })]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    marta = await register("Marta");
    peteris = await register("Peteris");
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
  });

  async function register(username: string): Promise<Player> {
    const made = await auth.register({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` });
    if (!made.ok) throw new Error(made.error);
    return { id: made.user.id, key: made.user.publicKey, token: made.token };
  }

  async function read(address: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
    const response = await fetch(`${base}/profile/${address}`, { headers });
    return { status: response.status, body: await response.text() };
  }

  /** The card others see; fails when the answer is not one. */
  async function card(player: Player) {
    const { status, body } = await read(player.key);
    expect(status).toBe(200);
    return publicProfileSchema.parse(JSON.parse(body));
  }

  async function own(token?: string, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown }> {
    const { status, body } = await read("me", { ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), ...headers });
    return { status, body: JSON.parse(body) as unknown };
  }

  async function save(body: unknown, token?: string, address = "me", headers: Record<string, string> = {}) {
    const response = await fetch(`${base}/profile/${address}`, {
      method: "PUT",
      headers: { "content-type": "application/json", ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), ...headers },
      body: JSON.stringify(body)
    });
    return { status: response.status, body: (await response.json()) as unknown };
  }

  /** Multiplayer games won one after the other. */
  async function win(player: Player, games: number): Promise<void> {
    for (let game = 0; game < games; game += 1) {
      const matchId = `${player.id}:${game}`;
      await storage.recordUserMatchOutcome(matchId, player.id, "win", START + game);
      await storage.recordGameResult({
        id: `mp:${matchId}:${player.id}`,
        userId: player.id,
        mode: "mp",
        placement: 1,
        roundCount: 1,
        bidMet: 1,
        bidExceeded: 0,
        bidMissed: 0,
        completedAt: START + game
      });
    }
  }

  async function give(player: Player, itemId: string): Promise<void> {
    await storage.applyLedger({ id: `${player.id}:${itemId}`, userId: player.id, delta: 1, reason: "store_purchase", ref: itemId, now });
  }

  const claimBossTask = (player: Player) => wallet.creditWeeklyTaskReward(player.id, "weekly:20261221:boss30", 150_000);

  describe("anyone's card", () => {
    it("tells the name, the avatar, the look, the trophies and the stats", async () => {
      expect(await card(peteris)).toEqual({
        username: "Peteris",
        avatar: "avatar-01",
        loadout: {},
        trophies: [],
        stats: { wins: 0, winRate: 0, games: 0, classicWins: 0 }
      });

      await win(marta, 6);
      await storage.recordUserMatchOutcome("lost-1", marta.id, "lose", 1);
      await storage.recordUserMatchOutcome("lost-2", marta.id, "lose", 1);
      await give(marta, FRAME);
      await storage.putLoadout(marta.id, { frame: FRAME, theme: "theme.bubbles" }, now);
      await claimBossTask(marta);
      expect(await card(marta)).toEqual({
        username: "Marta",
        avatar: "avatar-01",
        loadout: { frame: FRAME },
        trophies: ["trophy.boss-slayer", "trophy.win-streak"],
        stats: { wins: 6, winRate: 0.75, games: 8, classicWins: 0 }
      });
    });

    it("tells nothing else of the account, whoever asks", async () => {
      await win(marta, 5);
      await give(marta, SUPPORT_HUMAN_ITEM_ID);
      await storage.setUserLanguage(marta.id, "lv", now);
      await storage.setUserAvatar({ userId: marta.id, contentType: "image/webp", bytes: new Uint8Array([1]), updatedAt: now + 7 });

      const { body } = await read(marta.key);
      const mine = await read(marta.key, { authorization: `Bearer ${marta.token}` });
      expect(mine.body).toBe(body);

      const told = JSON.parse(body) as Record<string, unknown>;
      expect(Object.keys(told).sort()).toEqual(["avatar", "loadout", "stats", "trophies", "username"]);
      // The day of the account's last change is not told by the version of its picture either.
      expect(told.avatar).toMatch(new RegExp(`^custom:${marta.key}:\\d{1,5}$`));
      for (const secret of [marta.id, "@", String(now).slice(0, 6), "5000", "127.0.0.1", "lv", SUPPORT_HUMAN_ITEM_ID]) {
        expect(body.replace(marta.key, ""), secret).not.toContain(secret);
      }
    });

    it("tells the step of the tree and nothing else of it, with hidden stats too, and no word of a tree that is not planted", async () => {
      const before = await read(marta.key);
      expect(JSON.parse(before.body)).not.toHaveProperty("tree");
      await wallet.creditTreeFruit(marta.id, "20261224", 1_000);
      expect(await read(marta.key)).toEqual(before);

      await storage.applyLedger({ id: "gift", userId: marta.id, delta: 400_000, reason: "admin_adjust", ref: "gift", now });
      await wallet.buyTreeStep(marta.id, 1, 100_000);
      expect(JSON.parse((await read(marta.key)).body)).toEqual({ ...(JSON.parse(before.body) as object), tree: 1 });
      await wallet.buyTreeStep(marta.id, 2, 300_000);
      await save({ publicStats: false, showcase: null }, marta.token);
      expect(JSON.parse((await read(marta.key)).body)).toEqual({ username: "Marta", avatar: "avatar-01", loadout: {}, trophies: [], tree: 2 });
      expect(await card(peteris)).not.toHaveProperty("tree");
    });

    it("gives a new picture a new address", async () => {
      const picture = { userId: marta.id, contentType: "image/webp", bytes: new Uint8Array([1]) };
      await storage.setUserAvatar({ ...picture, updatedAt: 1 });
      const first = (await card(marta)).avatar;
      expect((await card(marta)).avatar).toBe(first);
      await storage.setUserAvatar({ ...picture, updatedAt: 2 });
      expect((await card(marta)).avatar).not.toBe(first);
    });

    it("answers one and the same 404 to whatever is not the key of an account", async () => {
      await storage.hardDeleteUser(peteris.id);
      const addresses = [
        marta.id,
        marta.id.replaceAll("-", ""),
        "marta@x.co",
        encodeURIComponent("marta@x.co"),
        "Marta",
        marta.key.toUpperCase(),
        marta.key.slice(1),
        `${marta.key}/`,
        `${marta.key}%00`,
        "%",
        "",
        "me/",
        "ME",
        "f".repeat(32),
        peteris.key
      ];
      for (const address of addresses) {
        expect(await read(address), address).toEqual(NOT_FOUND);
        expect(await read(address, { authorization: `Bearer ${marta.token}` }), address).toEqual(NOT_FOUND);
      }
    });

    it("is not kept by a browser or a proxy", async () => {
      const response = await fetch(`${base}/profile/${marta.key}`);
      expect(response.headers.get("cache-control")).toBe("no-store");
    });
  });

  describe("one's own card", () => {
    it("is read by its owner alone, as it was last saved, and is not kept by a browser", async () => {
      expect(await own()).toEqual({ status: 401, body: { error: "unauthorized" } });
      expect(await own("not-a-token")).toEqual({ status: 401, body: { error: "unauthorized" } });

      await win(marta, 5);
      const earned = ["trophy.win-streak"];
      expect(await own(marta.token)).toEqual({ status: 200, body: { publicStats: true, showcase: null, earned } });
      expect(await own(peteris.token)).toEqual({ status: 200, body: { publicStats: true, showcase: null, earned: [] } });

      for (const choice of [{ publicStats: false, showcase: earned }, { publicStats: false, showcase: [] }, { publicStats: true, showcase: null }]) {
        const saved = await save(choice, marta.token);
        expect(saved).toEqual({ status: 200, body: { ...choice, earned } });
        expect(await own(marta.token)).toEqual(saved);
      }
      const response = await fetch(`${base}/profile/me`, { headers: { authorization: `Bearer ${marta.token}` } });
      expect(response.headers.get("cache-control")).toBe("no-store");
    });

    it("shows the first trophies earned until the player chooses, and none when that is the choice", async () => {
      await win(marta, 5);
      await claimBossTask(marta);
      await save({ publicStats: false, showcase: null }, marta.token);
      expect((await card(marta)).trophies).toEqual(["trophy.boss-slayer", "trophy.win-streak"]);
      await save({ publicStats: false, showcase: [] }, marta.token);
      expect((await card(marta)).trophies).toEqual([]);
    });

    it("hides the stats at once and leaves no trace of them, and keeps the trophies", async () => {
      await win(marta, 5);
      const { trophies } = await card(marta);
      expect(trophies).toEqual(["trophy.win-streak"]);

      expect(await save({ publicStats: false, showcase: null }, marta.token)).toEqual({
        status: 200,
        body: { publicStats: false, showcase: null, earned: ["trophy.win-streak"] }
      });
      const hidden = await read(marta.key);
      expect(JSON.parse(hidden.body)).toEqual({ username: "Marta", avatar: "avatar-01", loadout: {}, trophies });

      // More games change nothing in the answer.
      await storage.recordUserMatchOutcome("one-more", marta.id, "lose", 1);
      expect(await read(marta.key)).toEqual(hidden);

      await save({ publicStats: true, showcase: null }, marta.token);
      expect((await card(marta)).stats).toEqual({ wins: 5, winRate: 5 / 6, games: 6, classicWins: 0 });
    });

    it("shows the chosen trophies in the chosen order, and the same when it is sent twice", async () => {
      await win(marta, 5);
      await claimBossTask(marta);
      const choice = { publicStats: true, showcase: ["trophy.win-streak", "trophy.boss-slayer"] };
      const first = await save(choice, marta.token);
      expect(first).toEqual({ status: 200, body: { ...choice, earned: ["trophy.boss-slayer", "trophy.win-streak"] } });
      expect(await save(choice, marta.token)).toEqual(first);
      expect((await card(marta)).trophies).toEqual(choice.showcase);

      await save({ publicStats: true, showcase: ["trophy.boss-slayer"] }, marta.token);
      expect((await card(marta)).trophies).toEqual(["trophy.boss-slayer"]);
    });

    it("refuses the whole of a choice with anything wrong in it, and changes nothing", async () => {
      await win(marta, 5);
      const kept = { publicStats: false, showcase: ["trophy.win-streak"] };
      await save(kept, marta.token);
      const before = await read(marta.key);

      const showcases = [
        ["trophy.win-streak", "trophy.cup-champion"],
        ["trophy.win-streak", "trophy.unheard-of"],
        ["trophy.club-patron"],
        ["trophy.win-streak", "trophy.win-streak"],
        Array.from({ length: 7 }, () => "trophy.win-streak"),
        [7],
        "trophy.win-streak"
      ];
      const bodies = [
        ...showcases.map((showcase) => ({ publicStats: true, showcase })),
        { publicStats: "yes", showcase: [] },
        { publicStats: true },
        { showcase: [] },
        { publicStats: true, showcase: [], userId: peteris.id },
        [],
        null
      ];
      for (const body of bodies) {
        const answer = await save(body, marta.token);
        expect(answer.status, JSON.stringify(body)).toBe(400);
      }
      expect(await storage.getProfileOf(marta.id)).toMatchObject(kept);
      expect(await read(marta.key)).toEqual(before);
    });

    it("is changed only by its owner", async () => {
      await win(marta, 5);
      const before = await read(marta.key);
      const hide = { publicStats: false, showcase: [] };

      expect((await save(hide)).status).toBe(401);
      expect((await save(hide, "not-a-token")).status).toBe(401);
      for (const address of [marta.key, marta.id]) {
        expect(await save(hide, peteris.token, address)).toEqual({ status: 404, body: { error: "not_found" } });
      }
      expect((await save(hide, peteris.token)).status).toBe(200);
      expect(await read(marta.key)).toEqual(before);
      expect(await card(peteris)).not.toHaveProperty("stats");
    });
  });

  it("answers one address 120 times in 15 minutes, reading and saving each", async () => {
    const from = (ip: string) => ({ "x-forwarded-for": ip });
    for (let time = 0; time < 120; time += 1) {
      // A guess costs as much as a hit.
      expect((await read(time % 2 === 0 ? marta.key : "nobody", from("10.0.0.1"))).status).not.toBe(429);
      expect((await save({}, undefined, "me", from("10.0.0.1"))).status).toBe(401);
    }
    expect(await read(marta.key, from("10.0.0.1"))).toEqual({ status: 429, body: '{"error":"rate_limited"}' });
    expect((await save({}, marta.token, "me", from("10.0.0.1"))).status).toBe(429);
    expect((await read(marta.key, from("10.0.0.2"))).status).toBe(200);
    now += WINDOW_MS;
    expect((await read(marta.key, from("10.0.0.1"))).status).toBe(200);
  });
});
