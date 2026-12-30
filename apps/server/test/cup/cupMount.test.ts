import type { AddressInfo } from "node:net";

import { cup as cupRules } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createCupHandler } from "../../src/cup/cupRoutes.js";
import { WAKE_INTERVAL_MS, mountCup, type CupModule } from "../../src/cup/mountCup.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { GiftTill } from "../../src/reactions/GiftTill.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";
import { NetWorld } from "./netWorld.js";
import { describeIfPostgres } from "./pgSchema.js";
import { DEAL_PAUSE, PACE } from "./tableWorld.js";
import { CUP_ID, FEE, OPENS, START, World } from "./world.js";

// Plays many fake-clock steps against a real database: vitest's 5 s default times it out on a loaded machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

type HttpServer = ReturnType<typeof createHealthHttpServer>;

async function listen(server: HttpServer): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const close = (server: HttpServer): Promise<void> =>
  new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));

/** The server as `index.ts` builds it: the cup handler is there only if the module is. */
const serverWith = (module: CupModule | undefined): HttpServer =>
  createHealthHttpServer({ apiHandlers: [...(module ? [module.handler] : [])] });

describe("CUP_MODE without PostgreSQL", () => {
  let storage: SqliteStorage;
  let auth: AuthService;
  let wallet: WalletService;
  const clock = (): number => 100_000;
  const common = { clock, webOrigins: [], dev: true, trustProxy: false, createScheduler: () => noopTurnTimerScheduler, pace: PACE, eyeOwners: undefined, onBalance: () => undefined };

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
      apiHandlers: [
        createCupHandler({
          ...common,
          auth,
          service: { current: broken, register: broken, withdraw: broken, checkIn: broken, donate: broken, patrons: broken }
        })
      ]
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

describe("CUP_MODE on: the cup's tables", () => {
  let storage: SqliteStorage;

  beforeEach(() => {
    storage = new SqliteStorage({ filename: ":memory:" });
  });

  afterEach(async () => {
    await storage.close();
  });

  /** The gateway with the tables of a mounted module attached, as `index.ts` attaches them. No query is made, so the database is never reached. */
  function mounted(
    pace: { readonly botPaceMs: number; readonly trickPauseMs: number },
    chatFilter?: (text: string) => string
  ): { world: NetWorld; module: CupModule } {
    const modules: CupModule[] = [];
    const world = new NetWorld({
      tables: (clock) => {
        const module = mountCup({
          mode: "on",
          databaseUrl: "postgres://nobody@127.0.0.1:1/none",
          auth: new AuthService({ store: storage, clock: clock.now }),
          wallet: new WalletService({ coins: storage, clock: clock.now }),
          gifts: new GiftTill(new WalletService({ coins: storage, clock: clock.now })),
          clock: clock.now,
          webOrigins: [],
          dev: true,
          trustProxy: false,
          createScheduler: clock.createScheduler,
          pace,
          eyeOwners: undefined,
          onBalance: () => undefined,
          ...(chatFilter !== undefined ? { chatFilter } : {}),
          startLoop: () => ({ kick: () => undefined, stop: () => Promise.resolve() })
        });
        if (module === undefined) throw new Error("the module was not mounted");
        modules.push(module);
        return module.tables;
      }
    });
    return { world, module: modules[0]! };
  }

  it("a table opened in the module's tables reaches its player, on the clock and at the pace the module was mounted with", async () => {
    const { world, module } = mounted({ botPaceMs: 250, trickPauseMs: 900 });
    const ann = await world.connect("ann");
    world.open({ people: ["ann", null, null, null], rounds: 1 });
    expect(ann.table()).toMatchObject({ serverNow: world.clock.now(), view: { moment: { kind: "dealing" } } });
    world.clock.advance(DEAL_PAUSE);

    world.play([ann], () => ann.table()?.view.moment.kind === "over");

    // How long the table waited before it said the next thing, after each bid and after each trick.
    const messages = ann.tables();
    const waits = (after: "bid" | "trick"): Set<number> =>
      new Set(
        messages.flatMap((message, index) =>
          messages[index - 1]?.events.at(-1)?.type === after ? [message.serverNow - messages[index - 1]!.serverNow] : []
        )
      );
    // After a bid the next turn opens one bot pace later; after a trick, one trick pause later.
    expect([...waits("bid")]).toEqual([250]);
    expect([...waits("trick")]).toEqual([900]);
    await module.stop();
  });

  it("the chat of the module's tables masks words with the filter the module was mounted with, and with none it masks nothing", async () => {
    const texts: string[] = [];
    for (const filter of [(text: string) => text.replace(/heck/g, "****"), undefined]) {
      const { world, module } = mounted(PACE, filter);
      const [ann, ben] = await world.connectAll(["ann", "ben"]);
      const key = world.open();

      ann!.chat(key, "what the heck");

      texts.push(ben!.lines()[0]!.message.text);
      await module.stop();
    }

    expect(texts).toEqual(["what the ****", "what the heck"]);
  });

  it("a sticker is sent by an account whose wallet holds its pack", async () => {
    const { world, module } = mounted(PACE);
    const wallet = new WalletService({ coins: storage, clock: world.clock.now });
    await storage.createUser({ id: "ann", username: "ann", usernameNorm: "ann", passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
    await wallet.adminAdjust("ann", "for-the-pack", 1);
    await wallet.purchaseItem("ann", "stickers.moods", 1, "store_purchase");
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const key = world.open();

    ann!.react(key, "sticker.sleepy");
    ben!.react(key, "sticker.sleepy");

    await vi.waitFor(() => expect([ann!.answers(), ben!.answers()]).toEqual([["ok"], ["reaction_not_owned"]]));
    expect(ben!.reactions()).toEqual(["0 sticker.sleepy"]);
    await module.stop();
  });

  it("a gift is paid from the account's wallet, and the one it is for has the coins they had", async () => {
    const { world, module } = mounted(PACE);
    const wallet = new WalletService({ coins: storage, clock: world.clock.now });
    for (const id of ["ann", "ben"]) {
      await storage.createUser({ id, username: id, usernameNorm: id, passwordHash: "x", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
      await wallet.getBalance(id);
    }
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const key = world.open();

    ann!.give(key, 1, 1, "gift.rose");

    await vi.waitFor(() => expect(ben!.gifts()).toEqual(["0>1 gift.rose"]));
    expect([await wallet.getBalance("ann"), await wallet.getBalance("ben")]).toEqual([3_500, 5_000]);
    await module.stop();
  });

  it("stopping the module stops its tables: no timer is left, and their players are told", async () => {
    const { world, module } = mounted(PACE);
    const ann = await world.connect("ann");
    world.open({ startsIn: 60_000 });
    expect(world.clock.pendingTimers()).toBeGreaterThan(0);

    await module.stop();

    expect(module.tables.size).toBe(0);
    expect(world.clock.pendingTimers()).toBe(0);
    expect(ann.cupFrames().at(-1)).toMatchObject({ type: "CUP_TABLE_CLOSED" });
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
    trustProxy: false,
    createScheduler: () => noopTurnTimerScheduler,
    pace: PACE,
    eyeOwners: undefined,
    onBalance: () => undefined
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

  it("on: the module tells whose name is frozen: an account still in a running cup, and nobody else", async () => {
    const module = mountCup({ ...options("on"), startLoop: () => ({ kick: () => undefined, stop: () => Promise.resolve() }) });
    if (module === undefined) throw new Error("the module was not mounted");
    try {
      const cupIn = (id: string, startsAt: number, state: string): Promise<unknown> =>
        world.schema.sql.query(
          `INSERT INTO cups (id, game, local_start, tz, starts_at, state, stage_idx, entry_fee, guarantee, seed, seed_commit)
           VALUES ($1, 'poker', 'local-' || $1, 'Europe/Riga', $2, $3, CASE WHEN $3 = 'running' THEN 0 END, 100, 1000, 'aa', 'bb')`,
          [id, startsAt, state]
        );
      const entered = async (cupId: string, userId: string, state: string): Promise<void> => {
        await world.addUser(userId, 0);
        await world.schema.sql.query(`INSERT INTO cup_entries (cup_id, user_id, attempt, state, display_name, out_stage) VALUES ($1, $2, 1, $3, $2, CASE WHEN $3 = 'eliminated' THEN 0 END)`, [cupId, userId, state]);
      };
      await cupIn("cup-2026-W50", 300, "running");
      await cupIn("cup-2026-W49", 200, "paid");
      await entered("cup-2026-W50", "playing", "playing");
      await entered("cup-2026-W50", "finalist", "finalist");
      await entered("cup-2026-W50", "out", "eliminated");
      await entered("cup-2026-W49", "champion", "finalist");
      await world.addUser("stranger", 0);

      const frozen = [];
      for (const userId of ["playing", "finalist", "out", "champion", "stranger"]) {
        if (await module.nameFrozen(userId)) frozen.push(userId);
      }
      expect(frozen).toEqual(["playing", "finalist"]);
    } finally {
      await module.stop();
    }
  });

  it("on: the module tells whether a cup is on: from check-in to its end, whatever else is due", async () => {
    const module = mountCup({ ...options("on"), startLoop: () => ({ kick: () => undefined, stop: () => Promise.resolve() }) });
    if (module === undefined) throw new Error("the module was not mounted");
    try {
      await world.schema.sql.query(
        `INSERT INTO cups (id, game, local_start, tz, starts_at, state, entry_fee, guarantee)
         VALUES ('cup-2026-W50', 'poker', 'local', 'Europe/Riga', 300, 'registration', 100, 1000)`
      );
      const seen: Record<string, boolean> = {};
      for (const state of ["registration", "check_in", "running", "finished", "paid"]) {
        await world.schema.sql.query(`UPDATE cups SET state = $1::text, stage_idx = CASE WHEN $1::text = 'running' THEN 0 END, seed = CASE WHEN $1::text = 'registration' THEN NULL ELSE 'aa' END, seed_commit = CASE WHEN $1::text = 'registration' THEN NULL ELSE 'bb' END`, [state]);
        seen[state] = await module.inPlay();
      }
      expect(seen).toEqual({ registration: false, check_in: true, running: true, finished: false, paid: false });
    } finally {
      await module.stop();
    }
  });

  it("on: the wake loop is given the service's wake, which creates the cup, and the route answers", async () => {
    const wakes: (() => Promise<void>)[] = [];
    const stopLoop = vi.fn(() => Promise.resolve());
    const module = mountCup({
      ...options("on"),
      startLoop: (wake, intervalMs) => {
        expect(intervalMs).toBe(WAKE_INTERVAL_MS);
        // The loop is the safety net of the cup's start: a start it has to make itself is at most this late.
        expect(WAKE_INTERVAL_MS).toBeLessThanOrEqual(2_000);
        wakes.push(wake);
        return { kick: () => undefined, stop: stopLoop };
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

  it("on: a wake of the mounted module starts a cup whose start has come, and a player's connection is sent its table and told where it stands", async () => {
    // Nine accounts in the cup, checked in: all that was done before the start.
    const before = await world.instance();
    await before.wake();
    const account = await auth.register({ username: "mounted", password: "not-a-real-password", email: "mounted@test.invalid" });
    if (!account.ok) throw new Error("could not create the account");
    await world.wallet.adminAdjust(account.user.id, "test-top-up-mounted", FEE - (await world.wallet.grantSignupBonus(account.user.id)));
    const others = Array.from({ length: 8 }, (_unused, index) => `mounted-${index + 1}`);
    for (const userId of others) {
      await world.addUser(userId, FEE);
    }
    const players = [account.user.id, ...others];
    for (const userId of players) {
      expect(await before.register(userId, CUP_ID)).toMatchObject({ ok: true });
    }
    world.clock.now = OPENS;
    await before.wake();
    for (const userId of players) {
      expect(await before.checkIn(userId, CUP_ID)).toMatchObject({ ok: true });
    }

    // The server at the start instant: the gateway has the module's extension, as `index.ts` attaches it.
    world.clock.now = START;
    const wakes: (() => Promise<void>)[] = [];
    const ticks: (() => Promise<void>)[] = [];
    const modules: CupModule[] = [];
    const net = new NetWorld({
      startAt: START,
      tables: (clock) => {
        const module = mountCup({
          ...options("on"),
          eyeOwners: async (userIds) => new Map(userIds.map((userId) => [userId, "a-team"])),
          clock: clock.now,
          createScheduler: clock.createScheduler,
          startLoop: (wake) => {
            wakes.push(wake);
            return { kick: () => undefined, stop: () => Promise.resolve() };
          },
          startLive: (tick) => {
            ticks.push(tick);
            return () => undefined;
          }
        });
        if (module === undefined) throw new Error("the module was not mounted");
        modules.push(module);
        return module.tables;
      },
      extension: () => modules[0]!.extension
    });
    const module = modules[0]!;
    const server = serverWith(module);
    const base = await listen(server);
    try {
      const client = await net.connect(players[0]);
      expect(client.cupFrames()).toEqual([]);
      const said = vi.spyOn(console, "error").mockImplementation(() => undefined);

      await wakes[0]?.();

      // The conductor's lines go to the server's log.
      expect(said.mock.calls.map((call) => String(call[0]))).toEqual([expect.stringMatching(/^\[cup\] cup-2026-W51: started with a field of 9, 0 did not check in \(\d+ ms\)$/u)]);
      said.mockRestore();

      const gap = cupRules.CUP_CONFIG.gapMs;
      const table = client.table()?.view;
      expect(table).toMatchObject({ cupId: CUP_ID, stage: 0, moment: { kind: "countdown", startsAt: START + gap }, you: { ownEye: "waiting" } });
      const response = await fetch(`${base}/cup/current`, { headers: { authorization: `Bearer ${account.token}` } });
      expect(await response.json()).toMatchObject({
        cup: { id: CUP_ID, state: "running" },
        me: { entry: { state: "playing" }, standing: { kind: "playing", stage: 0, tableNo: table?.tableNo } }
      });

      // The same connection subscribes to the live topics and is sent them, its own `me` with its table.
      client.say({ type: "CUP_SUBSCRIBE", topics: ["summary", "stage:0", "me"] });
      await ticks[0]?.();
      await new Promise((resolve) => setImmediate(resolve));
      const live = client.frames.map((frame) => JSON.parse(frame) as { type: string; topic?: string; data?: unknown }).filter((frame) => frame.type === "CUP_SNAPSHOT");
      expect(live.map((frame) => frame.topic).sort()).toEqual(["me", "stage:0", "summary"]);
      expect(live.find((frame) => frame.topic === "summary")?.data).toMatchObject({ cup: { id: CUP_ID, state: "running" }, played: { cupId: CUP_ID, current: 0 } });
      expect(live.find((frame) => frame.topic === "me")?.data).toMatchObject({ seat: { stage: 0, tableNo: table?.tableNo }, status: { player: { code: "playing" } } });
      expect(live.find((frame) => frame.topic === "stage:0")?.data).toMatchObject({ tables: [{ st: "wait" }, { st: "wait" }, { st: "wait" }] });
    } finally {
      await close(server);
      await module.stop();
    }
  });

  it("on: the player of a cup that is called off is told what they have now that the fee is back", async () => {
    const before = await world.instance();
    await before.wake();
    await world.addUser("alone", FEE + 700);
    expect(await before.register("alone", CUP_ID)).toMatchObject({ ok: true });
    world.clock.now = START;
    const [told, wakes]: [unknown[], (() => Promise<void>)[]] = [[], []];
    const module = mountCup({
      ...options("on"),
      onBalance: (...now) => void told.push(now),
      startLoop: (wake) => {
        wakes.push(wake);
        return { kick: () => undefined, stop: () => Promise.resolve() };
      }
    });
    if (module === undefined) throw new Error("the module was not mounted");
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      // It is called off in one pass, and the fee goes back in the next.
      await wakes[0]?.();
      expect(told).toEqual([]);
      await wakes[0]?.();
      expect(told).toEqual([["alone", FEE + 700]]);
      expect(await world.balance("alone")).toBe(FEE + 700);
    } finally {
      said.mockRestore();
      await module.stop();
    }
  });

  it("on: the real loop wakes at once, and stopping lets that wake finish: the cup exists before anyone asks", async () => {
    const module = mountCup(options("on"));
    if (module === undefined) throw new Error("the module was not mounted");

    await module.stop();

    expect((await world.cups()).map((row) => row.id)).toEqual([CUP_ID]);
  });
});
