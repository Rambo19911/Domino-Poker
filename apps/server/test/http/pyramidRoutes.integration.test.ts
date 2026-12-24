import type { AddressInfo } from "node:net";

import { moveText, solve } from "@domino-poker/core/pyramid";
import { readPyramidDeal, type PyramidDay } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { DailyTaskService } from "../../src/daily/DailyTaskService.js";
import { createDailyTaskHandler } from "../../src/http/dailyTaskRoutes.js";
import { createPyramidHandler } from "../../src/http/pyramidRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { PyramidService } from "../../src/pyramid/PyramidService.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const START = Date.UTC(2026, 11, 24, 12);
const MIDNIGHT = Date.UTC(2026, 11, 25);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = "20261224";
const ORIGIN = "http://localhost:3000";

interface Player {
  readonly token: string;
  readonly key: string;
}

/** The fewest parks a deal can be cleared with, and moves that do it. */
function solved(deal: string | undefined): { readonly par: number; readonly moves: readonly string[] } {
  const solution = deal === undefined ? null : solve(readPyramidDeal(deal), 2);
  if (solution === null) throw new Error("no deal that can be cleared");
  return { par: solution.par, moves: solution.line.map(moveText) };
}

describe("Daily Pyramid HTTP routes (integration)", () => {
  let now: number;
  let storage: SqliteStorage;
  let auth: AuthService;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let marta: Player;

  beforeEach(async () => {
    now = START;
    const clock = () => now;
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    const common = { auth, webOrigins: [ORIGIN], clock, dev: false };
    const daily = new DailyTaskService({ stats: storage, wallet: new WalletService({ coins: storage, clock }), clock });
    server = createHealthHttpServer({
      apiHandlers: [
        createPyramidHandler({ ...common, pyramid: new PyramidService({ store: storage, clock }), trustProxy: true }),
        createDailyTaskHandler({ ...common, daily })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    marta = await register("Marta");
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await storage.close();
  });

  async function register(username: string): Promise<Player> {
    const made = await auth.register({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` });
    if (!made.ok) throw new Error(made.error);
    return { token: made.token, key: made.user.publicKey };
  }

  /** `player`: nobody for a guest. */
  async function ask(method: "GET" | "POST", path: string, player?: Pick<Player, "token">, body?: string, address = "10.0.0.1") {
    const headers = { "x-forwarded-for": address, ...(player ? { authorization: `Bearer ${player.token}` } : {}) };
    const response = await fetch(`${base}/daily/${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
    return { status: response.status, body: (await response.json()) as unknown };
  }
  async function dayFrom(answer: ReturnType<typeof ask>): Promise<PyramidDay> {
    const { status, body } = await answer;
    expect(status).toBe(200);
    return body as PyramidDay;
  }
  const look = (player?: Player) => dayFrom(ask("GET", "pyramid", player));
  const open = (player?: Player) => dayFrom(ask("POST", "pyramid/open", player, "{}"));
  const finish = (player: Player | undefined, moves: readonly string[], over: object = {}) =>
    ask("POST", "pyramid/finish", player, JSON.stringify({ day: DAY, moves, undos: 2, ...over }));
  const refused = (status: number, error: string) => ({ status, body: { error } });

  it("the deal and the clock come with opening, a solved line clears it for 1,000 coins, and once is all", async () => {
    const before = await look(marta);
    expect(before).toEqual({ day: DAY, par: expect.any(Number), pockets: 2, serverNow: START, endsAt: MIDNIGHT, run: null, top: [], me: null });

    now += MINUTE;
    const opened = await open(marta);
    expect(opened).toEqual({ ...before, serverNow: now, deal: expect.any(String), run: { status: "open", startedAt: now } });
    const { par, moves } = solved(opened.deal);
    expect(par).toBe(before.par);

    now += 90_000;
    expect(await look(marta)).toEqual({ ...opened, serverNow: now });
    const first = await finish(marta, moves);
    const cleared = {
      ...opened,
      serverNow: now,
      run: { status: "cleared", parks: par, undos: 2, timeMs: 90_000, place: 1 },
      top: [{ place: 1, publicKey: marta.key, username: "Marta", avatar: expect.any(String), parks: par, timeMs: 90_000 }]
    };
    expect(first).toEqual({ status: 200, body: { day: cleared, coins: 1_000, balance: 1_000 } });

    now += MINUTE;
    expect(await finish(marta, moves, { undos: 0 })).toEqual({ status: 200, body: { day: { ...cleared, serverNow: now }, coins: 0, balance: 1_000 } });
    expect(await open(marta)).toEqual({ ...cleared, serverNow: now });
  });

  it("a guest gets the same deal by opening it, without a clock, and has no result", async () => {
    const { deal } = await open(marta);
    expect(await open()).toMatchObject({ deal, run: null, me: null });
    const again = await look();
    expect([again.run, "deal" in again]).toEqual([null, false]);
    expect(await finish(undefined, solved(deal).moves)).toEqual(refused(401, "unauthorized"));
    expect(await finish({ token: "no-such-token", key: "" }, [])).toEqual(refused(401, "unauthorized"));
  });

  it("moves that are wrong or do not clear it are refused, and the run stays open", async () => {
    expect(await finish(marta, [])).toEqual(refused(409, "not_opened"));
    const { deal, run } = await open(marta);
    const { moves } = solved(deal);
    for (const wrong of [["t0", ...moves], [...moves, "p27"], ["p28"]]) expect(await finish(marta, wrong), wrong.join()).toEqual(refused(409, "wrong_move"));
    for (const short of [[], moves.slice(0, -1)]) expect(await finish(marta, short), short.join()).toEqual(refused(409, "not_cleared"));
    expect((await look(marta)).run).toEqual(run);
    expect(await finish(marta, moves)).toMatchObject({ status: 200, body: { coins: 1_000 } });
  });

  it("yesterday's pyramid is taken until one o'clock, for yesterday's list", async () => {
    const janis = await register("Janis");
    const { deal, par } = await open(marta);
    await open(janis);
    const { moves } = solved(deal);

    now = MIDNIGHT + 59 * MINUTE;
    expect(await finish(marta, moves)).toMatchObject({
      status: 200,
      body: { coins: 1_000, day: { day: DAY, deal, par, endsAt: MIDNIGHT, top: [{ publicKey: marta.key }], run: { place: 1 } } }
    });
    now = MIDNIGHT + 61 * MINUTE;
    expect(await finish(janis, moves)).toEqual(refused(409, "day_over"));
    expect(await finish(marta, moves)).toMatchObject({ status: 200, body: { coins: 0, day: { day: DAY, run: { place: 1 } } } });
    const today = await look(marta);
    expect(today).toMatchObject({ day: "20261225", endsAt: MIDNIGHT + 24 * HOUR, run: null, top: [] });
    expect("deal" in today).toBe(false);
  });

  it("two accounts stand on the list, and nobody is told another's undos or moves", async () => {
    const janis = await register("Janis");
    const { deal } = await open(marta);
    await open(janis);
    const { par, moves } = solved(deal);
    now += HOUR;
    await finish(janis, moves);
    now += HOUR;
    await finish(marta, moves);

    const forGuest = await look();
    expect(forGuest.top.map(({ place, publicKey, timeMs }) => [place, publicKey, timeMs])).toEqual([
      [1, janis.key, HOUR],
      [2, marta.key, 2 * HOUR]
    ]);
    for (const row of forGuest.top) expect(Object.keys(row).sort()).toEqual(["avatar", "parks", "place", "publicKey", "timeMs", "username"]);
    expect((await look(marta)).run).toEqual({ status: "cleared", parks: par, undos: 2, timeMs: 2 * HOUR, place: 2 });
  });

  it("a finish that is not one is no input", async () => {
    await open(marta);
    const invalid = refused(400, "invalid_input");
    expect(await finish(marta, ["left"])).toEqual(invalid);
    expect(await ask("POST", "pyramid/finish", marta, "not json")).toEqual(invalid);
  });

  it.each([
    ["GET", "pyramid", 120, 200],
    ["POST", "pyramid/open", 60, 200],
    ["POST", "pyramid/finish", 60, 400]
  ] as const)("%s /daily/%s: %i an hour for an account, and for a guest's address", async (method, path, limit, status) => {
    const send = (player?: Player, address?: string) => ask(method, path, player, method === "POST" ? "{}" : undefined, address);
    for (let i = 0; i < limit; i += 1) expect((await send(marta)).status).toBe(status);
    expect(await send(marta)).toEqual(refused(429, "rate_limited"));
    const guest = path === "pyramid/finish" ? 401 : status;
    for (let i = 0; i < limit; i += 1) expect((await send()).status).toBe(guest);
    expect(await send()).toEqual(refused(429, "rate_limited"));
    expect((await send(undefined, "10.0.0.2")).status).toBe(guest);
    now += HOUR;
    expect((await send(marta)).status).toBe(status);
  });

  it("the daily tasks keep every other path under /daily/", async () => {
    expect((await ask("GET", "tasks", marta)).status).toBe(200);
    expect(await ask("GET", "pyramids", marta)).toEqual(refused(404, "not_found"));
    expect(await ask("GET", "pyramid/open", marta)).toEqual(refused(404, "not_found"));
    expect(await ask("POST", "pyramid/solve", marta, "{}")).toEqual(refused(404, "not_found"));
  });

  it("the page of another origin may ask", async () => {
    const answer = await fetch(`${base}/daily/pyramid/finish`, { method: "OPTIONS", headers: { origin: ORIGIN } });
    expect([answer.status, answer.headers.get("access-control-allow-origin")]).toEqual([204, ORIGIN]);
  });

  it("a failure of the database is a 500, and the log does not quote the deal", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(storage, "ensurePyramidDay").mockRejectedValue(new Error("Failing row contains (the seed)"));
    expect(await ask("GET", "pyramid")).toEqual(refused(500, "internal_error"));
    expect(log.mock.calls).toEqual([["[pyramid] route failed: Error"]]);
  });
});
