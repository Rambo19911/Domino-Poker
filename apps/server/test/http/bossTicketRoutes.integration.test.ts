import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { DailyTaskService } from "../../src/daily/DailyTaskService.js";
import { createBossTicketHandler } from "../../src/http/bossTicketRoutes.js";
import { createDailyTaskHandler } from "../../src/http/dailyTaskRoutes.js";
import { createProfileHandler } from "../../src/http/profileRoutes.js";
import { createSpRewardHandler } from "../../src/http/spRewardRoutes.js";
import { createStatsHandler } from "../../src/http/statsRoutes.js";
import { createStoreHandler } from "../../src/http/storeRoutes.js";
import { createWeeklyTaskHandler } from "../../src/http/weeklyTaskRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { LeaderboardService } from "../../src/leaderboard/LeaderboardService.js";
import { ProfileService } from "../../src/profile/ProfileService.js";
import { BossTicketService } from "../../src/sp/BossTicketService.js";
import { FASTEST_BOSS_GAME_MS } from "../../src/sp/bossTicket.js";
import { SpRewardTokens } from "../../src/sp/SpRewardTokens.js";
import { PlayerStatsService } from "../../src/stats/PlayerStatsService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { LoadoutService } from "../../src/store/LoadoutService.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { WeeklyTaskService } from "../../src/weekly/WeeklyTaskService.js";
import { querySqlite } from "../storage/querySqlite.js";

const START = Date.UTC(2026, 11, 23, 12);
const uuid = (n: number): string => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

interface Player {
  readonly id: string;
  readonly key: string;
  readonly token: string;
}

/** The whole server a boss ticket could reach, its routes in the order given. */
describe("boss ticket HTTP routes (integration)", () => {
  let now: number;
  let storage: SqliteStorage;
  let auth: AuthService;
  let wallet: WalletService;
  let leaderboard: LeaderboardService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let marta: Player;

  beforeEach(async () => {
    now = START;
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    wallet = new WalletService({ coins: storage, clock });
    const loadouts = new LoadoutService({ store: storage, wallet, clock });
    const stats = new PlayerStatsService({ store: storage });
    const store = new StoreService(wallet);
    leaderboard = new LeaderboardService({ store: storage, clock, size: 10, minGames: 0, refreshMs: 0, listLooks: loadouts.listLooks });
    let tokens = 0;
    const common = { auth, webOrigins: [], clock, dev: true };
    server = createHealthHttpServer({
      apiHandlers: [
        // The routes of ordinary games come first here: whoever is asked first, each answers its own paths.
        createSpRewardHandler({
          ...common,
          wallet,
          stats,
          tokens: new SpRewardTokens({ store: storage, clock, ttlMs: 7_200_000, maxPerUser: 3, createId: () => `game-${(tokens += 1)}` })
        }),
        createBossTicketHandler({ ...common, wallet, tickets: new BossTicketService({ store: storage, wallet, clock }) }),
        createStoreHandler({ ...common, store, loadouts }),
        createProfileHandler({ ...common, profiles: new ProfileService({ store: storage, wallet, loadouts }), trustProxy: false }),
        createDailyTaskHandler({ ...common, daily: new DailyTaskService({ stats: storage, wallet, clock, launchEpochMs: 0 }) }),
        createWeeklyTaskHandler({ ...common, weekly: new WeeklyTaskService({ stats: storage, wallet, clock, launchEpochMs: 0 }) }),
        createStatsHandler({ ...common, stats, store })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    marta = await register("Marta", 495_000);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
  });

  /** An account with its first 5,000 coins and `more`. */
  async function register(username: string, more = 0): Promise<Player> {
    const made = await auth.register({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` });
    if (!made.ok) throw new Error(made.error);
    const { id, publicKey: key } = made.user;
    await wallet.grantSignupBonus(id);
    if (more > 0) await wallet.adminAdjust(id, `more-${id}`, more);
    return { id, key, token: made.token };
  }

  async function ask(method: "GET" | "POST" | "PUT", path: string, body?: unknown, player: Player | undefined = marta) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(player ? { authorization: `Bearer ${player.token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    return { status: response.status, body: (await response.json()) as unknown };
  }
  const buy = (n: number, tier = "silver", player = marta) => ask("POST", "/sp/boss-ticket/buy", { tier, uuid: uuid(n) }, player);
  const start = (n: number, player = marta) => ask("POST", "/sp/boss-ticket/start", { ticketId: uuid(n) }, player);
  const finish = (n: number, placement: number, player = marta) => ask("POST", "/sp/boss-ticket/finish", { ticketId: uuid(n), placement }, player);
  const view = async (player = marta) => (await ask("GET", "/sp/boss-ticket", undefined, player)).body;
  const play = async (n: number, placement: number) => {
    await start(n);
    now += FASTEST_BOSS_GAME_MS;
    return finish(n, placement);
  };
  const ticket = (n: number, tier: string, status: string, starts: number) => ({ id: uuid(n), tier, status, starts });

  it("a guest gets 401 from every one of them", async () => {
    const guest = (method: "GET" | "POST", path: string, body?: unknown) =>
      fetch(`${base}${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async (answer) => [answer.status, await answer.json()]);
    const refused = [401, { error: "unauthorized" }];
    expect(await guest("GET", "/sp/boss-ticket")).toEqual(refused);
    expect(await guest("POST", "/sp/boss-ticket/buy", { tier: "silver", uuid: uuid(1) })).toEqual(refused);
    expect(await guest("POST", "/sp/boss-ticket/start", { ticketId: uuid(1) })).toEqual(refused);
    expect(await guest("POST", "/sp/boss-ticket/finish", { ticketId: uuid(1), placement: 1 })).toEqual(refused);
  });

  it("a ticket is bought, started and won: a point, and the coins are gone", async () => {
    expect(await view()).toEqual({ open: null, points: 0 });
    expect(await buy(1)).toEqual({ status: 200, body: { ticket: ticket(1, "silver", "open", 0), balance: 475_000 } });
    expect(await view()).toEqual({ open: { id: uuid(1), tier: "silver", starts: 0 }, points: 0 });
    expect(await start(1)).toEqual({ status: 200, body: { ticket: ticket(1, "silver", "open", 1) } });
    now += FASTEST_BOSS_GAME_MS;
    expect(await finish(1, 1)).toEqual({ status: 200, body: { status: "won", pointsAwarded: 1, points: 1 } });
    expect(await view()).toEqual({ open: null, points: 1 });
    expect(await wallet.getBalance(marta.id)).toBe(475_000);
  });

  it("an obsidian ticket gives 5 points; no other place than the 1st gives any", async () => {
    expect(await buy(1, "obsidian")).toMatchObject({ body: { balance: 400_000 } });
    expect(await play(1, 1)).toMatchObject({ body: { status: "won", pointsAwarded: 5, points: 5 } });
    for (const placement of [2, 3, 4]) {
      await buy(placement);
      expect(await play(placement, placement)).toEqual({ status: 200, body: { status: "lost", pointsAwarded: 0, points: 5 } });
    }
  });

  it("the same uuid is the same ticket and is paid once, also when it was played long ago", async () => {
    await buy(1);
    expect(await buy(1)).toEqual({ status: 200, body: { ticket: ticket(1, "silver", "open", 0), balance: 475_000 } });
    await play(1, 1);
    expect(await buy(1)).toEqual({ status: 200, body: { ticket: ticket(1, "silver", "won", 1), balance: 475_000 } });
    expect(await buy(1, "obsidian")).toEqual({ status: 409, body: { error: "ticket_mismatch" } });
    expect(await wallet.getBalance(marta.id)).toBe(475_000);
  });

  it("a second ticket waits until the first cannot be played any more", async () => {
    await buy(1);
    expect(await buy(2)).toEqual({ status: 409, body: { error: "ticket_open" } });
    await start(1);
    expect(await buy(2)).toEqual({ status: 409, body: { error: "ticket_open" } });
    await start(1);
    expect(await view()).toEqual({ open: { id: uuid(1), tier: "silver", starts: 2 }, points: 0 });
    expect(await buy(2)).toEqual({ status: 200, body: { ticket: ticket(2, "silver", "open", 0), balance: 450_000 } });
    now += FASTEST_BOSS_GAME_MS;
    expect(await finish(1, 1)).toEqual({ status: 200, body: { status: "lost", pointsAwarded: 0, points: 0 } });
  });

  it("too few coins buy nothing, and the answer says how many there are", async () => {
    const poor = await register("Poor", 19_999);
    expect(await buy(1, "silver", poor)).toEqual({ status: 402, body: { error: "insufficient_coins", balance: 24_999 } });
    expect(await view(poor)).toEqual({ open: null, points: 0 });
  });

  it("a third start loses the ticket", async () => {
    await buy(1);
    await start(1);
    expect(await start(1)).toEqual({ status: 200, body: { ticket: ticket(1, "silver", "open", 2) } });
    for (let again = 0; again < 2; again += 1) expect(await start(1)).toEqual({ status: 409, body: { error: "ticket_used_up" } });
    expect(await view()).toEqual({ open: null, points: 0 });
    now += FASTEST_BOSS_GAME_MS;
    expect(await finish(1, 1)).toMatchObject({ body: { status: "lost", points: 0 } });
  });

  it("a finish without a start, or sooner than a game can end, is refused and leaves the ticket open", async () => {
    await buy(1);
    expect(await finish(1, 1)).toEqual({ status: 409, body: { error: "ticket_not_started" } });
    await start(1);
    now += FASTEST_BOSS_GAME_MS - 1;
    expect(await finish(1, 1)).toEqual({ status: 409, body: { error: "finished_too_soon" } });
    expect(await view()).toEqual({ open: { id: uuid(1), tier: "silver", starts: 1 }, points: 0 });
    now += 1;
    expect(await finish(1, 1)).toMatchObject({ body: { status: "won" } });
  });

  it("a second finish gets the first answer, whatever place it says", async () => {
    await buy(1);
    const first = await play(1, 1);
    expect(await finish(1, 1)).toEqual(first);
    expect(await finish(1, 4)).toEqual(first);
    await buy(2);
    const lost = await play(2, 3);
    expect(await finish(2, 1)).toEqual(lost);
    expect(await view()).toEqual({ open: null, points: 1 });
  });

  it("another account's ticket is like one that is not there", async () => {
    const peteris = await register("Peteris", 100_000);
    await buy(1);
    await start(1);
    now += FASTEST_BOSS_GAME_MS;
    const unknown = { status: 404, body: { error: "unknown_ticket" } };
    expect(await start(1, peteris)).toEqual(unknown);
    expect(await finish(1, 1, peteris)).toEqual(unknown);
    expect(await start(9)).toEqual(unknown);
    expect(await finish(9, 1)).toEqual(unknown);
    // The uuid is each account's own.
    expect(await buy(1, "obsidian", peteris)).toMatchObject({ status: 200, body: { ticket: { id: uuid(1), tier: "obsidian" }, balance: 5_000 } });
    expect(await finish(1, 1)).toMatchObject({ body: { status: "won", points: 1 } });
    expect(await view(peteris)).toMatchObject({ points: 0 });
  });

  it("what cannot be read is 400, another path or method 404", async () => {
    const invalid = { status: 400, body: { error: "invalid_input" } };
    expect(await ask("POST", "/sp/boss-ticket/buy", { tier: "gold", uuid: uuid(1) })).toEqual(invalid);
    expect(await ask("POST", "/sp/boss-ticket/buy", { tier: "silver", uuid: "1" })).toEqual(invalid);
    expect(await ask("POST", "/sp/boss-ticket/buy", { tier: "silver", uuid: uuid(1), price: 1 })).toMatchObject({ status: 200, body: { balance: 475_000 } });
    expect(await ask("POST", "/sp/boss-ticket/start", {})).toEqual(invalid);
    expect(await ask("POST", "/sp/boss-ticket/finish", { ticketId: uuid(1), placement: 5 })).toEqual(invalid);
    expect((await ask("GET", "/sp/boss-ticket/buy")).status).toBe(404);
    expect((await ask("POST", "/sp/boss-ticket/other", {})).status).toBe(404);
    expect((await ask("POST", "/sp/boss-tickets", {})).status).toBe(404);
  });

  it("buying is limited like the store's purchases: 200 an hour", async () => {
    await buy(1);
    for (let n = 1; n < 200; n += 1) await buy(1);
    expect(await buy(1)).toEqual({ status: 429, body: { error: "rate_limited" } });
    expect((await start(1)).status).toBe(200);
    now += 60 * 60 * 1000;
    expect((await buy(1)).status).toBe(200);
  });

  it("a fault says nothing of itself, and takes no coins", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = vi.spyOn(storage, "buyBossTicket").mockRejectedValue(new Error("no database"));
    expect(await buy(1)).toEqual({ status: 500, body: { error: "internal_error" } });
    broken.mockRestore();
    expect(await buy(1)).toMatchObject({ status: 200, body: { balance: 475_000 } });
  });

  describe("what a won ticket gives", () => {
    it("is the trophy on the player's card, from the first point", async () => {
      const card = async () => (await ask("GET", `/profile/${marta.key}`)).body;
      await buy(1);
      await play(1, 2);
      expect(await card()).toMatchObject({ trophies: [] });
      await buy(2);
      expect(await card()).toMatchObject({ trophies: [] });
      await play(2, 1);
      expect(await card()).toMatchObject({ trophies: ["trophy.boss-slayer"] });
      expect((await ask("GET", "/profile/me")).body).toMatchObject({ earned: ["trophy.boss-slayer"] });
    });

    it("is a title that is owned and can be worn, and not before its points", async () => {
      const CHALLENGER = "reward.title.boss-challenger";
      const HUNTER = "reward.title.boss-hunter";
      const wear = (title: string) => ask("PUT", "/store/loadout", { loadout: { title } });
      expect(await wear(CHALLENGER)).toEqual({ status: 400, body: { error: "not_owned" } });
      await buy(1, "obsidian");
      await play(1, 1);
      expect((await ask("GET", "/store/owned")).body).toMatchObject({ owned: [CHALLENGER] });
      expect(await wear(CHALLENGER)).toMatchObject({ status: 200, body: { public: { title: CHALLENGER } } });
      expect(await wear(HUNTER)).toEqual({ status: 400, body: { error: "not_owned" } });
      await buy(2, "obsidian");
      await play(2, 1);
      expect(await wear(HUNTER)).toMatchObject({ status: 200 });
      expect((await ask("GET", `/profile/${marta.key}`)).body).toMatchObject({ loadout: { title: HUNTER } });
    });

    it("is nothing that changes anything else: no coins, reward token, task, statistics or place in a list", async () => {
      // An ordinary boss game under way: its token must survive the ticket's.
      await ask("POST", "/sp/start", { difficulty: "epic", rounds: 30, variant: "weekly_bosses" });
      const tables = (querySqlite(storage, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name") as { name: string }[]).map(({ name }) => name);
      const everything = () => Object.fromEntries(tables.filter((name) => name !== "boss_tickets").map((name) => [name, querySqlite(storage, `SELECT * FROM ${name}`)]));
      const seen = async () => ({
        balance: await wallet.getBalance(marta.id),
        daily: (await ask("GET", "/daily/tasks")).body,
        weekly: (await ask("GET", "/weekly/tasks")).body,
        stats: (await ask("GET", "/stats")).body,
        leaders: await leaderboard.getResponse(marta.id, 10)
      });
      await buy(1, "obsidian");
      const [answers, rows] = [await seen(), everything()];
      expect(rows.sp_reward_tokens).toHaveLength(1);
      expect(rows.coin_ledger).toHaveLength(3);
      expect(answers).toMatchObject({ balance: 400_000, daily: { tasks: expect.anything() }, weekly: { tasks: expect.anything() } });

      expect(await play(1, 1)).toMatchObject({ body: { status: "won", pointsAwarded: 5 } });

      now -= FASTEST_BOSS_GAME_MS;
      expect(await seen()).toEqual(answers);
      // Only the sign-in remembers that time went by.
      const { auth_tokens: _before, ...before } = rows;
      const { auth_tokens: _after, ...after } = everything();
      expect(after).toEqual(before);
    });
  });
});
