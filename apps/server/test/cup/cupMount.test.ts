import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createCupHandler } from "../../src/cup/cupRoutes.js";
import { WAKE_INTERVAL_MS, mountCup, type CupModule } from "../../src/cup/mountCup.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { describeIfPostgres } from "./pgSchema.js";
import { CUP_ID, World } from "./world.js";

type HttpServer = ReturnType<typeof createHealthHttpServer>;

async function listen(server: HttpServer): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const close = (server: HttpServer): Promise<void> =>
  new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

/** The server as `index.ts` builds it: the cup handler is there only if the module is. */
const serverWith = (module: CupModule | undefined): HttpServer =>
  createHealthHttpServer(module ? { cupHandler: module.handler } : {});

describe("CUP_MODE without PostgreSQL", () => {
  let storage: SqliteStorage;
  let auth: AuthService;
  let wallet: WalletService;
  const clock = (): number => 100_000;
  const common = { clock, webOrigins: [], dev: true, trustProxy: false };

  beforeEach(() => {
    storage = new SqliteStorage({ filename: ":memory:" });
    auth = new AuthService({ store: storage, clock });
    wallet = new WalletService({ coins: storage, clock });
  });

  afterEach(async () => {
    await storage.close();
  });

  it("off: nothing is mounted, and /cup/* answers like any path the server does not know", async () => {
    const started = vi.fn();
    const module = mountCup({ ...common, mode: "off", databaseUrl: ":memory:", auth, wallet, startLoop: started });
    expect(module).toBeUndefined();
    expect(started).not.toHaveBeenCalled();

    const server = serverWith(module);
    const base = await listen(server);
    try {
      for (const [method, path] of [
        ["GET", "/cup/current"],
        ["POST", "/cup/register"],
        ["POST", "/cup/withdraw"],
        ["POST", "/cup/check-in"]
      ] as const) {
        const response = await fetch(`${base}${path}`, { method });
        const unknown = await fetch(`${base}/no-such-thing/at-all`, { method });
        expect(response.status, path).toBe(404);
        expect(await response.text(), path).toBe(await unknown.text());
      }
    } finally {
      await close(server);
    }
  });

  it("on: refuses to start on SQLite instead of running without a cup", () => {
    const started = vi.fn();
    expect(() =>
      mountCup({ ...common, mode: "on", databaseUrl: "./data/dev.sqlite", auth, wallet, startLoop: started })
    ).toThrow("CUP_MODE=on needs a PostgreSQL DATABASE_URL");
    expect(started).not.toHaveBeenCalled();
  });

  it("on: refuses to start without accounts or without the wallet", () => {
    const url = "postgres://nobody@127.0.0.1:1/none";
    expect(() => mountCup({ ...common, mode: "on", databaseUrl: url, auth: undefined, wallet })).toThrow(
      "CUP_MODE=on needs"
    );
    expect(() => mountCup({ ...common, mode: "on", databaseUrl: url, auth, wallet: undefined })).toThrow(
      "CUP_MODE=on needs"
    );
  });

  it("a failure inside a cup route answers 500 with a code, and the log line says only its kind", async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
      lines.push(parts.map(String).join(" "));
    });
    const broken = (): Promise<never> =>
      Promise.reject(Object.assign(new Error("SECRET-IN-MESSAGE"), { code: "23514", detail: "SECRET-IN-DETAIL" }));
    const server = createHealthHttpServer({
      cupHandler: createCupHandler({
        ...common,
        auth,
        service: { current: broken, register: broken, withdraw: broken, checkIn: broken }
      })
    });
    const base = await listen(server);
    try {
      const response = await fetch(`${base}/cup/current`);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "internal_error" });
      expect(lines).toEqual(["[cup] route failed: Error 23514"]);
    } finally {
      await close(server);
      spy.mockRestore();
    }
  });
});

describeIfPostgres("CUP_MODE on PostgreSQL", () => {
  let world: World;
  let auth: AuthService;

  beforeEach(async () => {
    world = await World.open();
    auth = new AuthService({ store: world.storage, clock: () => world.clock.now });
  });

  afterEach(async () => {
    await world.close();
  });

  const options = (mode: "off" | "on") => ({
    mode,
    databaseUrl: world.schema.url,
    auth,
    wallet: world.wallet,
    clock: () => world.clock.now,
    webOrigins: [],
    dev: true,
    trustProxy: false
  });

  it("off: no cup row is created, whatever is asked of the server", async () => {
    const module = mountCup(options("off"));
    const server = serverWith(module);
    const base = await listen(server);
    try {
      expect((await fetch(`${base}/cup/current`)).status).toBe(404);
      expect((await fetch(`${base}/cup/register`, { method: "POST", body: "{}" })).status).toBe(404);
    } finally {
      await close(server);
    }

    expect(module).toBeUndefined();
    expect(await world.cups()).toEqual([]);
    expect(await world.entries()).toEqual([]);
  });

  it("on: the wake loop is given the service's wake, which creates the cup, and the route answers", async () => {
    const wakes: (() => Promise<void>)[] = [];
    const stopLoop = vi.fn(() => Promise.resolve());
    const module = mountCup({
      ...options("on"),
      startLoop: (wake, intervalMs) => {
        expect(intervalMs).toBe(WAKE_INTERVAL_MS);
        wakes.push(wake);
        return { stop: stopLoop };
      }
    });
    if (module === undefined) throw new Error("the module was not mounted");
    const server = serverWith(module);
    const base = await listen(server);
    try {
      expect(wakes).toHaveLength(1);
      expect(await world.cups()).toEqual([]);
      await wakes[0]?.();
      expect((await world.cups()).map((row) => row.id)).toEqual([CUP_ID]);

      const response = await fetch(`${base}/cup/current`);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ cup: { id: CUP_ID, state: "registration" } });
    } finally {
      await close(server);
      await module.stop();
    }
    expect(stopLoop).toHaveBeenCalledTimes(1);
  });

  it("on: the real loop wakes at once, and stopping lets that wake finish: the cup exists before anyone asks", async () => {
    const module = mountCup(options("on"));
    if (module === undefined) throw new Error("the module was not mounted");

    await module.stop();

    expect((await world.cups()).map((row) => row.id)).toEqual([CUP_ID]);
  });
});
