import type { AddressInfo } from "node:net";

import { STARTING_COINS } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { DailyRewardsService } from "../../src/daily/DailyRewardsService.js";
import { DailyTaskService } from "../../src/daily/DailyTaskService.js";
import { TreeService } from "../../src/daily/TreeService.js";
import { createDailyRewardsHandler } from "../../src/http/dailyRewardsRoutes.js";
import { createDailyTaskHandler } from "../../src/http/dailyTaskRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const START = Date.UTC(2026, 11, 24, 12);
const HOUR = 3_600_000;
const ORIGIN = "http://localhost:3000";
const FIRST = "wheel:20261224:1";
const TREE_FIRST_DAY = Date.UTC(2026, 11, 25);

describe("Daily Wheel and Domino Tree HTTP routes (integration)", () => {
  let now: number;
  let storage: SqliteStorage;
  let auth: AuthService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let marta: string;
  let martaId: string;

  beforeEach(async () => {
    now = START;
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    const wallet = new WalletService({ coins: storage, clock });
    const tree = new TreeService({ games: storage, wallet, clock, firstDay: TREE_FIRST_DAY });
    const common = { auth, webOrigins: [ORIGIN], clock, dev: false };
    server = createHealthHttpServer({
      apiHandlers: [
        createDailyRewardsHandler({ ...common, tree, rewards: new DailyRewardsService({ store: storage, tree, clock }) }),
        createDailyTaskHandler({ ...common, daily: new DailyTaskService({ stats: storage, wallet, clock }) })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const made = await auth.register({ username: "Marta", password: "secret123", email: "marta@x.co" });
    if (!made.ok) throw new Error(made.error);
    marta = made.token;
    martaId = made.user.id;
    await finishGame("g");
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
  });

  const finishGame = (id: string) =>
    storage.recordGameResult({ id, userId: martaId, mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now });

  /** `token`: nobody for a guest. */
  async function ask(method: "GET" | "POST", path: string, token?: string, body?: string) {
    const response = await fetch(`${base}/daily/${path}`, { method, headers: token === undefined ? {} : { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body }) });
    return { status: response.status, body: (await response.json()) as unknown };
  }
  const look = (token?: string) => ask("GET", "rewards", token);
  const spin = (token: string | undefined, ref: unknown) => ask("POST", "wheel/spin", token, JSON.stringify({ ref }));
  const collect = (token?: string) => ask("POST", "tree/collect", token);
  const grow = (token: string | undefined, step: unknown) => ask("POST", "tree/grow", token, JSON.stringify({ step }));
  const refused = (status: number, error: string) => ({ status, body: { error } });

  const ready = { day: "20261224", earned: 1, used: 0, next: FIRST, goldenDays: 0, goldenReady: 0 };
  const done = { ...ready, used: 1, next: null, goldenDays: 1 };

  it("the page is told of the spin, makes it once, and hears the same when it asks again", async () => {
    expect(await look(marta)).toEqual({ status: 200, body: { serverDay: "20261224", secondsUntilReset: 43_200, wheel: ready } });
    const answer = await spin(marta, FIRST);
    expect(answer).toEqual({ status: 200, body: { spin: { ref: FIRST, stops: expect.any(Array), coins: expect.any(Number) }, balance: expect.any(Number), wheel: done } });
    const { spin: made, balance } = answer.body as { spin: { coins: number }; balance: number };
    expect([balance, made.coins > 0]).toEqual([made.coins, true]);
    expect(await spin(marta, FIRST)).toEqual(answer);
    expect(await look(marta)).toMatchObject({ body: { wheel: done } });
  });

  it("a ref of another day, or one not earned, is a 409 with the present view", async () => {
    for (const ref of ["wheel:20261225:1", "wheel:20261223:1", "wheel:20261224:2", "wheel:gold:1"]) {
      expect(await spin(marta, ref), ref).toEqual({ status: 409, body: { error: "no_spin", wheel: ready } });
    }
  });

  it("what is no ref is no input", async () => {
    const invalid = refused(400, "invalid_input");
    for (const ref of ["wheel:20261224:4", "wheel:20261399:1", "", null, 1, [FIRST], undefined]) expect(await spin(marta, ref), JSON.stringify(ref)).toEqual(invalid);
    for (const body of ["not json", "null", ""]) expect(await ask("POST", "wheel/spin", marta, body), body).toEqual(invalid);
  });

  it("a tree is planted for coins, gives its fruit once, and is seen in the rewards", async () => {
    now = TREE_FIRST_DAY;
    await finishGame("g2");
    await storage.applyLedger({ id: "l", userId: martaId, delta: 100_000, reason: "admin_adjust", ref: "l", now });
    expect((await look(marta)).body).toMatchObject({ tree: { step: 0, playedDays: 1, waiting: [], playedToday: true } });
    expect(await grow(marta, 2)).toEqual(refused(409, "not_next"));

    const fruit = { day: "20261225", coins: 1_000 };
    const planted = { step: 1, playedDays: 1, waiting: [fruit], playedToday: true };
    const bought = await grow(marta, 1);
    expect(bought).toEqual({ status: 200, body: { balance: STARTING_COINS, tree: planted } });
    expect(await grow(marta, 1)).toEqual(bought);
    expect((await look(marta)).body).toMatchObject({ tree: planted });
    expect(await grow(marta, 2)).toEqual(refused(409, "not_enough_days"));

    const picked = { balance: STARTING_COINS + 1_000, tree: { ...planted, waiting: [] } };
    expect(await collect(marta)).toEqual({ status: 200, body: { paid: [fruit], ...picked } });
    expect(await collect(marta)).toEqual({ status: 200, body: { paid: [], ...picked } });
  });

  it("only a step from 1 to 5 can be asked for", async () => {
    now = TREE_FIRST_DAY;
    for (const step of [0, 6, 1.5, "1", null, undefined]) expect(await grow(marta, step), String(step)).toEqual(refused(400, "invalid_input"));
    expect(await grow(marta, 5)).toEqual(refused(409, "not_next"));
  });

  it("before the first day of the tree there is none to see, to collect from or to grow", async () => {
    now = TREE_FIRST_DAY - 1;
    expect((await look(marta)).body).not.toHaveProperty("tree");
    expect(await collect(marta)).toEqual(refused(409, "not_open"));
    expect(await grow(marta, 1)).toEqual(refused(409, "not_open"));
  });

  it("a guest and a token that is logged out have no wheel and no tree", async () => {
    const other = await auth.login({ username: "Marta", password: "secret123" });
    if (!other.ok) throw new Error("no login");
    await auth.logout(other.token);
    for (const token of [undefined, "no-such-token", other.token]) {
      expect(await look(token)).toEqual(refused(401, "unauthorized"));
      expect(await spin(token, FIRST)).toEqual(refused(401, "unauthorized"));
      expect(await collect(token)).toEqual(refused(401, "unauthorized"));
      expect(await grow(token, 1)).toEqual(refused(401, "unauthorized"));
    }
    expect(await look(marta)).toMatchObject({ body: { wheel: ready } });
  });

  it.each([
    ["GET", "rewards", 120, 200],
    ["POST", "wheel/spin", 30, 400],
    ["POST", "tree/collect", 30, 409],
    ["POST", "tree/grow", 30, 400]
  ] as const)("%s /daily/%s: %i an hour for an account", async (method, path, limit, status) => {
    const send = () => ask(method, path, marta, method === "POST" ? "{}" : undefined);
    for (let i = 0; i < limit; i += 1) expect((await send()).status).toBe(status);
    expect(await send()).toEqual(refused(429, "rate_limited"));
    now += HOUR;
    expect((await send()).status).toBe(status);
  });

  it("the daily tasks keep every other path under /daily/", async () => {
    expect((await ask("GET", "tasks", marta)).status).toBe(200);
    for (const [method, path] of [["GET", "wheel/spin"], ["GET", "wheel"], ["GET", "tree"], ["GET", "tree/collect"], ["GET", "tree/grow"], ["GET", "rewards/all"]] as const) expect(await ask(method, path, marta), path).toEqual(refused(404, "not_found"));
    expect(await ask("POST", "rewards", marta, "{}")).toEqual(refused(404, "not_found"));
  });

  it("the page of another origin may ask", async () => {
    const answer = await fetch(`${base}/daily/wheel/spin`, { method: "OPTIONS", headers: { origin: ORIGIN } });
    expect([answer.status, answer.headers.get("access-control-allow-origin")]).toEqual([204, ORIGIN]);
  });

  it("a failure of the database is a 500, pays nothing, and the log does not quote the spin", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(storage, "settleWheelSpin").mockRejectedValueOnce(new Error("Failing row contains (the stops)"));
    expect(await spin(marta, FIRST)).toEqual(refused(500, "internal_error"));
    expect(log.mock.calls).toEqual([["[rewards] route failed: Error"]]);
    expect(await look(marta)).toMatchObject({ body: { wheel: ready } });
  });
});
