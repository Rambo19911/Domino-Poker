import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { DailyRewardsService } from "../../src/daily/DailyRewardsService.js";
import { DailyTaskService } from "../../src/daily/DailyTaskService.js";
import { createDailyRewardsHandler } from "../../src/http/dailyRewardsRoutes.js";
import { createDailyTaskHandler } from "../../src/http/dailyTaskRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const START = Date.UTC(2026, 11, 24, 12);
const HOUR = 3_600_000;
const ORIGIN = "http://localhost:3000";
const FIRST = "wheel:20261224:1";

describe("Daily Wheel HTTP routes (integration)", () => {
  let now: number;
  let storage: SqliteStorage;
  let auth: AuthService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let marta: string;

  beforeEach(async () => {
    now = START;
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    const common = { auth, webOrigins: [ORIGIN], clock, dev: false };
    server = createHealthHttpServer({
      apiHandlers: [
        createDailyRewardsHandler({ ...common, rewards: new DailyRewardsService({ store: storage, clock }) }),
        createDailyTaskHandler({ ...common, daily: new DailyTaskService({ stats: storage, wallet: new WalletService({ coins: storage, clock }), clock }) })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const made = await auth.register({ username: "Marta", password: "secret123", email: "marta@x.co" });
    if (!made.ok) throw new Error(made.error);
    marta = made.token;
    await storage.recordGameResult({ id: "g", userId: made.user.id, mode: "mp", placement: 4, roundCount: 7, bidMet: 7, bidExceeded: 0, bidMissed: 0, completedAt: now });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
  });

  /** `token`: nobody for a guest. */
  async function ask(method: "GET" | "POST", path: string, token?: string, body?: string) {
    const response = await fetch(`${base}/daily/${path}`, { method, headers: token === undefined ? {} : { authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body }) });
    return { status: response.status, body: (await response.json()) as unknown };
  }
  const look = (token?: string) => ask("GET", "rewards", token);
  const spin = (token: string | undefined, ref: unknown) => ask("POST", "wheel/spin", token, JSON.stringify({ ref }));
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

  it("a guest and a token that is logged out have no wheel", async () => {
    const other = await auth.login({ username: "Marta", password: "secret123" });
    if (!other.ok) throw new Error("no login");
    await auth.logout(other.token);
    for (const token of [undefined, "no-such-token", other.token]) {
      expect(await look(token)).toEqual(refused(401, "unauthorized"));
      expect(await spin(token, FIRST)).toEqual(refused(401, "unauthorized"));
    }
    expect(await look(marta)).toMatchObject({ body: { wheel: ready } });
  });

  it.each([
    ["GET", "rewards", 120, 200],
    ["POST", "wheel/spin", 30, 400]
  ] as const)("%s /daily/%s: %i an hour for an account", async (method, path, limit, status) => {
    const send = () => ask(method, path, marta, method === "POST" ? "{}" : undefined);
    for (let i = 0; i < limit; i += 1) expect((await send()).status).toBe(status);
    expect(await send()).toEqual(refused(429, "rate_limited"));
    now += HOUR;
    expect((await send()).status).toBe(status);
  });

  it("the daily tasks keep every other path under /daily/", async () => {
    expect((await ask("GET", "tasks", marta)).status).toBe(200);
    for (const [method, path] of [["GET", "wheel/spin"], ["GET", "wheel"], ["GET", "rewards/all"]] as const) expect(await ask(method, path, marta), path).toEqual(refused(404, "not_found"));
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
