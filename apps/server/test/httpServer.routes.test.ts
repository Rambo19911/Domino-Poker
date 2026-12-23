import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../src/auth/AuthService.js";
import { DailyTaskService } from "../src/daily/DailyTaskService.js";
import { createAuthHandler } from "../src/http/authRoutes.js";
import { createClientErrorHandler, type ClientErrorReport } from "../src/http/clientErrorRoutes.js";
import { createDailyTaskHandler } from "../src/http/dailyTaskRoutes.js";
import { createStatsHandler } from "../src/http/statsRoutes.js";
import { createWeeklyTaskHandler } from "../src/http/weeklyTaskRoutes.js";
import { createHealthHttpServer, type HealthHttpServerOptions } from "../src/httpServer.js";
import { PlayerStatsService } from "../src/stats/PlayerStatsService.js";
import { SqliteStorage } from "../src/storage/SqliteStorage.js";
import { StoreService } from "../src/store/StoreService.js";
import { WalletService } from "../src/wallet/WalletService.js";
import { WeeklyTaskService } from "../src/weekly/WeeklyTaskService.js";

type Handler = (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;

/** The API modules the server routes to, highest precedence first, as production orders them. */
const PRECEDENCE = [
  "chatTranslate",
  "admin",
  "contact",
  "spReward",
  "clientError",
  "stats",
  "daily",
  "weekly",
  "store",
  "slots",
  "cup",
  "auth"
] as const;
type Slot = (typeof PRECEDENCE)[number];
type Handlers = Partial<Record<Slot, Handler>>;

/** A path each module owns in production. */
const OWNED_PATH: Record<Slot, string> = {
  chatTranslate: "/chat/translate",
  admin: "/admin/session",
  contact: "/contact",
  spReward: "/sp/start",
  clientError: "/stats/client-error",
  stats: "/stats",
  daily: "/daily/tasks",
  weekly: "/weekly/tasks",
  store: "/store/owned",
  slots: "/slots/spin",
  cup: "/cup/current",
  auth: "/auth/me"
};

/** The handlers in `order` (production's by default), the way `index.ts` lists them. */
function optionsFor(handlers: Handlers, order: readonly Slot[]): HealthHttpServerOptions {
  return { apiHandlers: order.flatMap((slot) => handlers[slot] ?? []) };
}

const servers: ReturnType<typeof createHealthHttpServer>[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        )
    )
  );
});

async function serve(handlers: Handlers, order: readonly Slot[] = PRECEDENCE): Promise<string> {
  const server = createHealthHttpServer(optionsFor(handlers, order));
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A handler that answers `{ by: slot }` for every request `claims` accepts, and records each call. */
function fake(slot: Slot, claims: (path: string) => boolean, calls: Slot[] = []): Handler {
  return async (request, response) => {
    calls.push(slot);
    if (!claims(request.url ?? "/")) {
      return false;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ by: slot }));
    return true;
  };
}

function allSlots(make: (slot: Slot) => Handler, from = 0): Handlers {
  return Object.fromEntries(PRECEDENCE.slice(from).map((slot) => [slot, make(slot)]));
}

async function answeredBy(base: string, path: string): Promise<unknown> {
  const response = await fetch(`${base}${path}`);
  expect(response.status).toBe(200);
  return ((await response.json()) as { by: unknown }).by;
}

describe("API routing", () => {
  it("brings each module's own path to that module when all are mounted", async () => {
    const base = await serve(allSlots((slot) => fake(slot, (path) => path === OWNED_PATH[slot])));

    for (const slot of PRECEDENCE) {
      expect(await answeredBy(base, OWNED_PATH[slot])).toBe(slot);
    }
  });

  it("gives a request every module would claim to the earliest in the order", async () => {
    for (const [index, slot] of PRECEDENCE.entries()) {
      const base = await serve(allSlots((each) => fake(each, () => true), index));

      expect(await answeredBy(base, "/anything")).toBe(slot);
    }
  });

  it("asks no later module once one has answered, and logs no error", async () => {
    const logged = vi.spyOn(console, "error");
    const calls: Slot[] = [];
    const base = await serve(allSlots((slot) => fake(slot, (path) => path === OWNED_PATH[slot], calls)));

    await answeredBy(base, OWNED_PATH.stats);

    expect(calls).toEqual(PRECEDENCE.slice(0, PRECEDENCE.indexOf("stats") + 1));
    expect(logged).not.toHaveBeenCalled();
  });

  it("answers /health and /metrics itself, before any module", async () => {
    const calls: Slot[] = [];
    const base = await serve(allSlots((slot) => fake(slot, () => true, calls)));

    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/metrics`)).status).toBe(200);
    expect(calls).toEqual([]);
  });

  it("leaves a /health or /metrics request that is not a GET to the modules", async () => {
    const base = await serve(allSlots((slot) => fake(slot, () => true)));

    for (const path of ["/health", "/metrics"]) {
      const response = await fetch(`${base}${path}`, { method: "POST" });
      expect(await response.json()).toEqual({ by: PRECEDENCE[0] });
    }
  });

  it("answers 404 when no module claims the path", async () => {
    const calls: Slot[] = [];
    const base = await serve(allSlots((slot) => fake(slot, () => false, calls)));

    const response = await fetch(`${base}/nowhere`);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Not found" });
    expect(calls).toEqual(PRECEDENCE);
  });

  it("answers 404 when no module is mounted", async () => {
    const response = await fetch(`${await serve({})}/auth/me`);

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "Not found" });
  });

  it.each(PRECEDENCE)("answers 500, logs it and asks no later module when %s throws", async (thrower) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const calls: Slot[] = [];
    const base = await serve(
      allSlots((slot) =>
        slot === thrower
          ? async () => {
              calls.push(slot);
              throw new Error("boom");
            }
          : fake(slot, () => PRECEDENCE.indexOf(slot) > PRECEDENCE.indexOf(thrower), calls)
      )
    );

    const response = await fetch(`${base}/anything`);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "internal_error" });
    expect(calls).toEqual(PRECEDENCE.slice(0, PRECEDENCE.indexOf(thrower) + 1));
    expect(logged).toHaveBeenCalledWith("[http] api handler failed:", new Error("boom"));
  });

  it("keeps a module's own answer when it throws after answering", async () => {
    const base = await serve({
      auth: async (_request, response) => {
        response.writeHead(201, { "content-type": "application/json" });
        response.end(JSON.stringify({ by: "auth" }));
        throw new Error("late");
      }
    });

    const response = await fetch(`${base}/auth/me`);

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ by: "auth" });
  });
});

describe("API routing with the real handlers whose order the comments named", () => {
  const ORIGIN = "http://localhost:3000";
  const NOW = Date.UTC(2026, 6, 10, 12, 0, 0);
  let storage: SqliteStorage | undefined;

  afterEach(async () => {
    await storage?.close();
    storage = undefined;
  });

  function realHandlers(): { handlers: Handlers; reports: ClientErrorReport[] } {
    const clock = () => NOW;
    storage = new SqliteStorage({ filename: ":memory:" });
    const auth = new AuthService({ store: storage, clock });
    const wallet = new WalletService({ coins: storage, clock });
    const reports: ClientErrorReport[] = [];
    const dev = true;
    const webOrigins = [ORIGIN];
    return {
      reports,
      handlers: {
        clientError: createClientErrorHandler({
          report: (entry) => reports.push(entry),
          webOrigins,
          clock,
          dev,
          trustProxy: false
        }),
        stats: createStatsHandler({ auth, stats: new PlayerStatsService({ store: storage }), store: new StoreService(wallet), webOrigins, clock, dev }),
        daily: createDailyTaskHandler({
          auth,
          daily: new DailyTaskService({ stats: storage, wallet, clock, launchEpochMs: 0 }),
          webOrigins,
          clock,
          dev
        }),
        weekly: createWeeklyTaskHandler({
          auth,
          weekly: new WeeklyTaskService({ stats: storage, wallet, clock, launchEpochMs: 0 }),
          webOrigins,
          clock,
          dev
        }),
        auth: createAuthHandler({ auth, wallet, webOrigins, clock, dev, trustProxy: false })
      }
    };
  }

  // Each owns its own paths, so the order the comments asked for decides nothing today.
  it.each([
    ["production's order", PRECEDENCE],
    ["the reverse order", [...PRECEDENCE].reverse()]
  ])("brings each request to the handler that owns its path, in %s", async (_name, order) => {
    const { handlers, reports } = realHandlers();
    const base = await serve(handlers, order);

    const registered = await fetch(`${base}/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "Alice", password: "secret123", email: "alice@x.co" })
    });
    expect(registered.status).toBe(200);
    const { token } = (await registered.json()) as { token: string };
    const get = (path: string) => fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });

    const reported = await fetch(`${base}/stats/client-error`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ kind: "error", message: "x", path: "/", version: "8.2" })
    });
    expect(reported.status).toBe(204);
    expect(reports).toHaveLength(1);

    const stats = await get("/stats");
    expect(stats.status).toBe(200);
    expect(await stats.json()).toHaveProperty("mpPlacement");

    const daily = await get("/daily/tasks");
    expect(daily.status).toBe(200);
    expect(await daily.json()).toHaveProperty("serverDay");

    const weekly = await get("/weekly/tasks");
    expect(weekly.status).toBe(200);
    expect(await weekly.json()).toHaveProperty("tasks");

    const me = await get("/auth/me");
    expect(me.status).toBe(200);
    expect(await me.json()).toHaveProperty("user.username", "Alice");
  });
});
