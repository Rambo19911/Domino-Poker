import { classic } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountClassic, type ClassicModule, type MountClassicOptions } from "../../src/classic/mountClassic.js";
import type { WakeLoop } from "../../src/cup/wakeLoop.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { noopTurnTimerScheduler } from "../../src/timers/TurnTimerScheduler.js";
import { WalletService } from "../../src/wallet/WalletService.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { ClassicWorld } from "./classicWorld.js";
import { balanceOf, holdStates, openBook, START_COINS, type Book } from "./pgBook.js";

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

const common = {
  clock: () => 1_000_000,
  createScheduler: () => noopTurnTimerScheduler,
  botPaceMs: 800,
  busyElsewhere: () => false,
  avatarOf: () => null
} satisfies Partial<MountClassicOptions>;

describe("CLASSIC_MODE", () => {
  it("off: nothing is built, no loop starts, no connection is opened", () => {
    const loop = handLoop();
    const module = mountClassic({ ...common, mode: "off", databaseUrl: "postgres://nowhere.invalid/none", wallet: undefined, startLoop: loop.start });

    expect(module).toBeUndefined();
    expect(loop.held.pass).toBeUndefined();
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
});
