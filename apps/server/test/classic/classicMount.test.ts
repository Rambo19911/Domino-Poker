import type { AddressInfo } from "node:net";

import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountClassic, type ClassicModule, type MountClassicOptions } from "../../src/classic/mountClassic.js";
import type { WakeLoop } from "../../src/cup/wakeLoop.js";
import { createHealthHttpServer, type ApiHandler } from "../../src/httpServer.js";
import { GiftTill } from "../../src/reactions/GiftTill.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { ClassicWorld } from "./classicWorld.js";
import { balanceOf, holdStates, openBook, START_COINS, type Book } from "./pgBook.js";
import type { AuthService } from "../../src/auth/AuthService.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** A loop that runs its pass when the test says so, and records whether it was started and stopped. */
function handLoop() {
  const held: { pass?: () => Promise<void>; interval?: number; stopped: boolean } = { stopped: false };
  const start = (pass: () => Promise<void>, interval: number): WakeLoop => {
    held.pass = pass;
    held.interval = interval;
    return { kick: () => undefined, stop: async () => void (held.stopped = true) };
  };
  return { held, start };
}

/** Sign-ins of one account, whose token is its id. */
const signedIn = (userId: string): AuthService => ({ resolveToken: async (token: string) => (token === userId ? { id: userId } : undefined) }) as unknown as AuthService;

const common = {
  clock: () => 1_000_000,
  createScheduler: () => noopTurnTimerScheduler,
  fives: "off",
  botPaceMs: 800,
  busyElsewhere: () => false,
  profileOf: () => ({ avatar: null }),
  mayStartGame: () => true,
  matchChanged: () => undefined,
  webOrigins: ["http://localhost:3000"],
  dev: false,
  trustProxy: false,
  auth: signedIn("ann")
} satisfies Partial<MountClassicOptions>;

/** GET `path` from a server answering with `handlers`, as index.ts builds it. */
async function getFrom(handlers: readonly ApiHandler[], path: string, token?: string): Promise<{ status: number; body: unknown; origin: string | null }> {
  return (await getAllFrom(handlers, [path], token))[0]!;
}

/** GET each path in turn from one server, each as if from another address behind a proxy. */
async function getAllFrom(handlers: readonly ApiHandler[], paths: readonly string[], token?: string): Promise<{ status: number; body: unknown; origin: string | null }[]> {
  const server = createHealthHttpServer({ apiHandlers: handlers });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const answers = [];
    for (const [at, path] of paths.entries()) {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
        headers: { origin: "http://localhost:3000", "x-forwarded-for": `10.0.0.${at}`, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) }
      });
      answers.push({ status: response.status, body: (await response.json()) as unknown, origin: response.headers.get("access-control-allow-origin") });
    }
    return answers;
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("CLASSIC_MODE", () => {
  it("off: nothing is built, no loop starts, no connection is opened", () => {
    const loop = handLoop();
    const module = mountClassic({ ...common, mode: "off", databaseUrl: "postgres://nowhere.invalid/none", wallet: undefined, startLoop: loop.start });

    expect(module).toBeUndefined();
    expect(loop.held.pass).toBeUndefined();
  });

  it("off: the Classic routes do not exist, so the leaderboard and stats are 404", async () => {
    const module = mountClassic({ ...common, mode: "off", databaseUrl: "postgres://nowhere.invalid/none", wallet: undefined });
    const handlers = module ? [module.handler] : [];

    expect((await getFrom(handlers, "/classic/leaderboard")).status).toBe(404);
    expect((await getFrom(handlers, "/classic/stats/me", "ann")).status).toBe(404);
  });

  it("off: a client that asks for Classic is sent no CLASSIC_ frame, and nothing is charged", async () => {
    const world = new ClassicWorld({ attach: false });
    const ann = await world.connect("ann");

    ann.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    ann.create();
    await world.advance(1_000);

    expect(ann.frames.length).toBeGreaterThan(1);
    expect(ann.frames.join("")).not.toContain("CLASSIC_");
    expect(world.memory.ledger.size).toBe(0);
  });

  it("on without PostgreSQL refuses to start: Classic keeps its money in PostgreSQL only", async () => {
    const storage = new SqliteStorage({ filename: ":memory:" });
    const wallet = new WalletService({ coins: storage, clock: common.clock });
    try {
      expect(() => mountClassic({ ...common, mode: "on", databaseUrl: ":memory:", wallet })).toThrow(
        "CLASSIC_MODE=on needs a PostgreSQL DATABASE_URL: Classic Domino has no SQLite store."
      );
      expect(() => mountClassic({ ...common, mode: "on", databaseUrl: "postgres://x/y", wallet: undefined })).toThrow("CLASSIC_MODE=on");
      expect(() => mountClassic({ ...common, mode: "on", databaseUrl: "postgres://x/y", wallet, auth: undefined })).toThrow("CLASSIC_MODE=on");
    } finally {
      await storage.close();
    }
  });
});

describeIfPostgres("CLASSIC_MODE=on (PostgreSQL)", () => {
  let book: Book;
  let module: ClassicModule | undefined;

  afterEach(async () => {
    await module?.stop();
    await book.close();
  });

  it("mounts the classic1 extension and reconciles what a crashed process left: a fee taken in a room that is gone comes back", async () => {
    book = await openBook("classic_mount", ["ann"]);
    await book.money.debit({ entryId: "gone:e0:s0", userId: "ann", roomId: "gone", seat: 0, fee: 100 });
    const loop = handLoop();
    const logged: string[] = [];

    module = mountClassic({ ...common, mode: "on", databaseUrl: book.schema.url, wallet: book.wallet, startLoop: loop.start, log: (line) => logged.push(line) });
    expect(module!.extension.capability).toBe(classic.CLASSIC_CAPABILITY);
    expect(module!.extension.messagePrefix).toBe(classic.CLASSIC_MESSAGE_PREFIX);
    expect(loop.held.interval).toBe(60_000);
    await loop.held.pass!();

    expect(await balanceOf(book, "ann")).toBe(START_COINS);
    expect(await holdStates(book)).toEqual({ "gone:e0:s0": "refunded" });
    expect(logged).toContain("[classic] reconcile: refunded 1, dropped 0, abandoned 0, paid 0");
    const lines = logged.length;
    await loop.held.pass!();
    expect(logged, "a pass with nothing to do says nothing").toHaveLength(lines);

    await module!.stop();
    expect(loop.held.stopped).toBe(true);
    module = undefined;
    // A pass that cannot reach the database is logged, and the loop goes on.
    await loop.held.pass!();
    expect(logged.at(-1)).toMatch(/^\[classic\] reconcile failed \(/);
  });

  it("on: a sticker is sent by an account whose wallet holds its pack", async () => {
    book = await openBook("classic_mount_sticker", ["ann", "ben"]);
    await book.wallet.purchaseItem("ann", "stickers.moods", 1, "store_purchase");
    const world = new ClassicWorld({ attach: false });
    const { now: clock, createScheduler } = world.clock;
    module = mountClassic({ ...common, clock, createScheduler, mode: "on", databaseUrl: book.schema.url, wallet: book.wallet, startLoop: handLoop().start });
    world.gateway.attach(module!.extension);
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    ann!.create(50, 0);
    await module!.rooms.idle();
    const roomId = ann!.roomId();
    ben!.sit(roomId, 1);
    for (const seat of [2, 3]) ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    await module!.rooms.idle();
    world.clock.advance(CLASSIC_CONFIG.countdownMs);
    await module!.rooms.idle();

    ann!.react(roomId, "sticker.sleepy");
    ben!.react(roomId, "sticker.sleepy");

    await vi.waitFor(() => expect([ben!.reactions(), ben!.errors()]).toEqual([["0 sticker.sleepy"], ["reaction_not_owned"]]));
  });

  it("on: a gift is paid from the account's wallet, and the one it is for has the coins they had", async () => {
    book = await openBook("classic_mount_gift", ["ann", "ben"]);
    const world = new ClassicWorld({ attach: false });
    const { now: clock, createScheduler } = world.clock;
    module = mountClassic({ ...common, clock, createScheduler, mode: "on", databaseUrl: book.schema.url, wallet: book.wallet, gifts: new GiftTill(book.wallet), startLoop: handLoop().start });
    world.gateway.attach(module!.extension);
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    ann!.create(50, 0);
    await module!.rooms.idle();
    const roomId = ann!.roomId();
    ben!.sit(roomId, 1);
    for (const seat of [2, 3]) ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    await module!.rooms.idle();
    world.clock.advance(CLASSIC_CONFIG.countdownMs);
    await module!.rooms.idle();

    ann!.give(roomId, 1, 1, "gift.rose");

    await vi.waitFor(() => expect(ben!.gifts()).toEqual(["0>1 gift.rose"]));
    expect([await balanceOf(book, "ann"), await balanceOf(book, "ben")]).toEqual([START_COINS - 1_500, START_COINS]);
  });

  it.each(["off", "on"] as const)("on, CLASSIC_FIVES=%s: All Fives rooms are open to a page that knows them only when it is on, and their fees come back", async (fives) => {
    book = await openBook(`classic_mount_fives_${fives}`, ["ann", "ben", "cid", "dan"]);
    const world = new ClassicWorld({ attach: false });
    const { now: clock, createScheduler } = world.clock;
    module = mountClassic({ ...common, clock, createScheduler, fives, mode: "on", databaseUrl: book.schema.url, wallet: book.wallet, startLoop: handLoop().start });
    world.gateway.attach(module!.extension);
    const [ann, ben, cid, dan] = [await world.connect("ann", { fives: true }), await world.connect("ben", { fives: true }), await world.connect("cid", { fives: true }), await world.connect("dan", { fives: true })];
    ann.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    ann.create(50, 100, "fives");
    await module!.rooms.idle();

    if (fives === "off") {
      expect(ann.lists()[0]).not.toHaveProperty("games");
      expect([ann.errors(), ann.rooms()]).toEqual([["invalid"], []]);
      return;
    }
    expect(ann.lists()[0]!.games).toEqual(["classic", "fives"]);
    const roomId = ann.roomId();
    [ben, cid, dan].forEach((client, index) => client.sit(roomId, (index + 1) as 1 | 2 | 3));
    await module!.rooms.idle();
    world.clock.advance(CLASSIC_CONFIG.countdownMs);
    await module!.rooms.idle();
    expect(dan.fivesTable()).toMatchObject({ you: 3, table: { rules: "fives", phase: { kind: "playing" } } });
    expect(await balanceOf(book, "cid")).toBe(START_COINS - 100);
    // An update of the server closes the room in the middle of its match.
    await module!.rooms.stop();
    await module!.rooms.stop();
    for (const name of ["ann", "ben", "cid", "dan"]) expect(await balanceOf(book, name), name).toBe(START_COINS);
  });

  it("on: the Classic routes answer from the database, for the web origin", async () => {
    book = await openBook("classic_mount_routes", ["ann"]);
    module = mountClassic({ ...common, mode: "on", databaseUrl: book.schema.url, wallet: book.wallet, startLoop: handLoop().start });
    const handlers = [module!.handler];

    expect(await getFrom(handlers, "/classic/leaderboard")).toEqual({ status: 200, body: [], origin: "http://localhost:3000" });
    expect(await getFrom(handlers, "/classic/stats/me", "ann")).toMatchObject({ status: 200, body: { games: 0, places: [0, 0, 0, 0] } });
    expect((await getFrom(handlers, "/classic/stats/me")).status).toBe(401);
  });

  it("on, not behind a trusted proxy: X-Forwarded-For does not open a new allowance; 100 reads, then 429", async () => {
    book = await openBook("classic_mount_limit", []);
    module = mountClassic({ ...common, mode: "on", databaseUrl: book.schema.url, wallet: book.wallet, startLoop: handLoop().start });

    const answers = await getAllFrom([module!.handler], Array.from({ length: 101 }, () => "/classic/leaderboard"));

    expect(answers.slice(0, 100).every((answer) => answer.status === 200)).toBe(true);
    expect(answers[100]).toMatchObject({ status: 429, body: { error: "rate_limited" } });
  });
});
