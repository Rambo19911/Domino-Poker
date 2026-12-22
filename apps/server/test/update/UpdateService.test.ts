import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { update } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { WakeLoop } from "../../src/cup/wakeLoop.js";
import { UpdateFiles } from "../../src/update/UpdateFiles.js";
import { UpdateService, type UpdateServiceDeps } from "../../src/update/UpdateService.js";

const MIN = 60_000;
const START = Date.UTC(2026, 11, 21, 18, 0);
const times = { countdownMs: 10 * MIN, emergencyMs: 2 * MIN, nightHour: 4, timeZone: "Europe/Riga" };

/** One server beside its updater's directory. `restart` is a new process on the same directory. */
class World {
  readonly dir = mkdtempSync(join(tmpdir(), "update-service-"));
  now = START;
  humans = 1;
  cup = false;
  cupAsked = 0;
  version = "8.3";
  readonly mails: { subject: string; text: string }[] = [];
  readonly logged: string[] = [];
  mailBroken = false;
  service!: UpdateService;
  /** What the loop would run; the test runs it by hand. */
  tick!: () => Promise<void>;
  kicks = 0;
  interval = 0;

  async restart(more: Partial<UpdateServiceDeps> = {}): Promise<void> {
    this.service = new UpdateService({
      files: new UpdateFiles(this.dir, (line) => this.logged.push(line)),
      version: this.version,
      times,
      clock: () => this.now,
      activeHumans: () => this.humans,
      blackout: async () => ((this.cupAsked += 1), this.cup),
      mailAdmin: async (subject, text) => {
        if (this.mailBroken) throw new Error("mail is down");
        this.mails.push({ subject, text });
      },
      log: (line) => this.logged.push(line),
      startLoop: (wake, interval): WakeLoop => {
        this.tick = wake;
        this.interval = interval;
        return { kick: () => void (this.kicks += 1), stop: async () => undefined };
      },
      ...more
    });
    await this.service.start();
  }

  async after(ms: number): Promise<void> {
    this.now += ms;
    await this.tick();
  }

  put(name: string, value: unknown): void {
    writeFileSync(join(this.dir, name), JSON.stringify(value));
  }

  read(name: string): unknown {
    return readdirSync(this.dir).includes(name) ? JSON.parse(readFileSync(join(this.dir, name), "utf8")) : undefined;
  }

  enqueue(more: Partial<update.PendingRelease> = {}): void {
    this.put("pending.json", { id: "p1", version: "8.4", emergency: false, builtAt: this.now, firstPendingAt: this.now, ...more });
  }

  phase(): string {
    return this.service.view().phase;
  }
}

let world: World;

beforeEach(async () => {
  world = new World();
  await world.restart();
});

afterEach(() => rmSync(world.dir, { recursive: true, force: true }));

describe("UpdateService", () => {
  it("with nothing waiting: no file, no notice, games start, and the cup is not even asked", async () => {
    await world.tick();

    expect(world.interval).toBe(5_000);
    expect(readdirSync(world.dir)).toEqual([]);
    expect(world.service.mayStartGame()).toBe(true);
    expect(world.service.status()).toEqual({ version: "8.3", serverNow: START, notice: null });
    expect(world.service.view()).toMatchObject({ phase: "idle", since: null, deadline: null, forced: false });
    expect(world.cupAsked).toBe(0);
    expect(world.logged).toEqual([]);
  });

  it("an emergency is counted down for everybody, blocks new games, and is handed to the updater when the time comes", async () => {
    world.enqueue({ emergency: true });
    await world.after(0);

    const deadline = START + 2 * MIN;
    expect(world.service.status().notice).toEqual({ phase: "countdown", version: "8.4", deadline });
    expect(update.updateStatusSchema.parse(world.service.status())).toEqual(world.service.status());
    expect(world.service.mayStartGame()).toBe(false);

    await world.after(2 * MIN);

    expect(world.read("decision.json")).toEqual({ pendingId: "p1", version: "8.4", phase: "ready", deadline, forced: false, since: deadline });
    expect(world.service.status().notice).toEqual({ phase: "ready", version: "8.4", deadline });
    expect(world.service.mayStartGame()).toBe(false);
  });

  it("in the quiet wait and behind a cup nobody is told and games start", async () => {
    world.enqueue();
    await world.after(0);
    expect(world.phase()).toBe("quiet");
    expect([world.service.status().notice, world.service.mayStartGame()]).toEqual([null, true]);

    world.cup = true;
    await world.after(5_000);
    expect(world.phase()).toBe("blocked");
    expect([world.service.status().notice, world.service.mayStartGame()]).toEqual([null, true]);
  });

  it("ready at once on an empty server still says when", async () => {
    world.humans = 0;
    world.enqueue();
    await world.after(0);
    expect(world.service.status().notice).toEqual({ phase: "ready", version: "8.4", deadline: START });
  });

  it("the decision is written only when it changes", async () => {
    world.enqueue();
    await world.after(0);
    const written = (): number => statSync(join(world.dir, "decision.json"), { bigint: false }).mtimeMs;
    const first = written();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await world.after(5_000);
    expect(written()).toBe(first);
    expect(world.logged).toEqual(["[update] idle -> quiet (8.4)"]);
    rmSync(join(world.dir, "pending.json"));
    await world.after(0);
    expect(world.logged.slice(1)).toEqual(["[update] quiet -> idle"]);
  });

  it("a process that dies in the countdown: the next one goes on to the same deadline", async () => {
    world.enqueue({ emergency: true });
    await world.after(0);
    world.now += MIN;

    await world.restart();

    expect(world.service.status().notice).toEqual({ phase: "countdown", version: "8.4", deadline: START + 2 * MIN });
    expect(world.service.mayStartGame()).toBe(false);
  });

  it("the new version starts with its own release still in the queue: nothing waits any more", async () => {
    world.humans = 0;
    world.enqueue();
    await world.after(0);
    world.version = "8.4";

    await world.restart();

    expect(world.service.status()).toEqual({ version: "8.4", serverNow: START, notice: null });
    expect(world.read("decision.json")).toBeUndefined();
    expect(world.service.mayStartGame()).toBe(true);
    expect(world.service.view().pending).toBeNull();
  });

  it("a release that comes while the cup is being asked waits for the next round, and does not slip past the cup", async () => {
    world.humans = 0;
    world.enqueue();
    world.cup = true;
    await world.after(0);
    rmSync(join(world.dir, "pending.json"));
    await world.after(0);

    const round = world.tick();
    world.enqueue({ id: "p2" });
    await round;
    expect(world.phase()).toBe("idle");
    await world.after(0);
    expect(world.phase()).toBe("blocked");
  });

  it("what goes wrong in a round is logged once and does not undo the last decision", async () => {
    world.enqueue({ emergency: true });
    await world.after(0);
    const down = async (): Promise<boolean> => Promise.reject(new Error("no database"));
    await world.restart({ blackout: down });
    await world.after(5_000);
    await world.after(5_000);
    expect(world.logged.filter((line) => line.includes("no database"))).toEqual(["[update] a round failed: no database"]);
  });

  it("a match that starts or ends asks for a round, once the match has done what it was doing", async () => {
    world.service.nudge();
    expect(world.kicks).toBe(0);
    await new Promise((resolve) => setImmediate(resolve));
    expect(world.kicks).toBe(1);
  });

  it("a stopping server starts no game, whether the service sleeps or not", async () => {
    await world.service.stop();
    expect(world.service.mayStartGame()).toBe(false);
    await world.restart({ files: undefined });
    expect(world.service.mayStartGame()).toBe(true);
    await world.service.stop();
    expect(world.service.mayStartGame()).toBe(false);
  });
});

describe("UpdateService without UPDATE_DIR", () => {
  it("sleeps: a version and nothing else", async () => {
    world.enqueue({ emergency: true });
    await world.restart({ files: undefined });
    world.service.nudge();
    await new Promise((resolve) => setImmediate(resolve));

    expect(world.kicks).toBe(0);
    expect(world.service.status()).toEqual({ version: "8.3", serverNow: START, notice: null });
    expect(world.service.view()).toMatchObject({ enabled: false, phase: "idle", pending: null, nightAt: null, lastResult: null });
    expect(await world.service.force()).toBe(false);
    expect([world.service.cancel(), world.service.rollback()]).toEqual([false, false]);
    expect(readdirSync(world.dir)).toEqual(["pending.json"]);
  });
});

describe("the admin", () => {
  it("sees everything the page needs", async () => {
    world.enqueue({ emergency: true });
    const result = { version: "8.3", outcome: "applied", at: START - MIN, reason: null, commandId: null, previousVersion: "8.2" };
    world.put("result.json", result);
    await world.after(0);
    world.humans = 3;

    expect(world.service.view()).toEqual({
      enabled: true,
      version: "8.3",
      serverNow: START,
      phase: "countdown",
      since: START,
      deadline: START + 2 * MIN,
      forced: false,
      pending: { id: "p1", version: "8.4", emergency: true, builtAt: START, firstPendingAt: START },
      activeHumans: 3,
      previousVersion: "8.2",
      lastResult: result,
      command: null,
      // 04:00 in Riga, the first after 18:00 UTC on the 21st.
      nightAt: Date.UTC(2026, 11, 22, 2),
      countdownMs: 10 * MIN,
      forceCountdownMs: 2 * MIN,
      timeZone: "Europe/Riga"
    });
  });

  it("force passes a cup at once, holds over a restart, and is spent on the release it was pressed for", async () => {
    world.cup = true;
    world.enqueue();
    await world.after(0);

    expect(await world.service.force()).toBe(true);

    expect(world.service.view()).toMatchObject({ phase: "countdown", forced: true, deadline: START + 2 * MIN });
    await world.restart();
    expect(world.service.view()).toMatchObject({ phase: "countdown", forced: true, deadline: START + 2 * MIN });

    rmSync(join(world.dir, "pending.json"));
    await world.after(0);
    world.enqueue({ id: "p2" });
    await world.after(0);
    expect(world.service.view()).toMatchObject({ phase: "blocked", forced: false });
  });

  it("force with nothing waiting does nothing, not even to the next release", async () => {
    expect(await world.service.force()).toBe(false);
    world.enqueue();
    await world.after(0);
    expect(world.phase()).toBe("quiet");
  });

  it("cancel leaves the updater one command, however often it is pressed", async () => {
    expect(world.service.cancel()).toBe(false);
    world.enqueue();
    expect(world.service.cancel()).toBe(true);
    const command = update.updateCommandSchema.parse(world.read("command.json"));
    expect(command).toMatchObject({ kind: "cancel", at: START });
    expect(world.service.view().command).toEqual(command);

    expect(world.service.cancel()).toBe(true);
    expect(world.read("command.json")).toEqual(command);

    world.put("result.json", { version: "8.4", outcome: "cancelled", at: START, reason: null, commandId: command.id, previousVersion: "8.2" });
    expect(world.service.view().command).toBeNull();
    expect(world.service.cancel()).toBe(true);
    expect(world.read("command.json")).not.toEqual(command);
  });

  it("rollback needs a release to go back to, and replaces a waiting cancel", async () => {
    expect(world.service.rollback()).toBe(false);
    world.put("result.json", { version: "8.3", outcome: "applied", at: START, reason: null, commandId: null, previousVersion: "8.2" });
    world.enqueue();
    world.service.cancel();
    expect(world.service.rollback()).toBe(true);
    expect(world.read("command.json")).toMatchObject({ kind: "rollback", at: START });
  });
});

describe("mail to the admin", () => {
  const failed = { version: "8.4", outcome: "failed", at: START, reason: "no answer in 60 s", commandId: null, previousVersion: "8.2" };

  it("a failed update is told once, also over a restart; the next failure is told again", async () => {
    world.put("result.json", failed);
    await world.after(0);
    await world.after(5_000);
    await world.restart();

    expect(world.mails).toHaveLength(1);
    expect(world.mails[0]!.subject).toBe("Domino Poker: the update to 8.4 failed");
    expect(world.mails[0]!.text).toContain("no answer in 60 s");
    expect(world.mails[0]!.text).toContain("8.3");

    world.put("result.json", { ...failed, at: START + 1 });
    await world.after(0);
    expect(world.mails).toHaveLength(2);
  });

  it("a button the updater could not carry out is no failed update: it names the version that runs", async () => {
    world.put("result.json", { ...failed, version: "8.3", reason: "there is no release to go back to", commandId: "c1" });
    await world.after(0);
    expect(world.mails).toEqual([]);
  });

  it("a finished or cancelled one is not told", async () => {
    for (const outcome of ["applied", "cancelled"]) {
      world.put("result.json", { ...failed, outcome });
      await world.after(0);
    }
    expect(world.mails).toEqual([]);
  });

  it("an updater that does not come is told once, and games start again", async () => {
    world.humans = 0;
    world.enqueue();
    await world.after(0);
    expect([world.phase(), world.mails]).toEqual(["ready", []]);
    await world.after(update.READY_STALL_MS);
    await world.after(5_000);
    await world.restart();

    expect(world.phase()).toBe("stalled");
    expect(world.service.mayStartGame()).toBe(true);
    expect(world.service.status().notice).toBeNull();
    expect(world.mails.map((mail) => mail.subject)).toEqual(["Domino Poker: the update to 8.4 is stuck"]);
    expect(world.logged.some((line) => line.includes("the update to 8.4 is stuck"))).toBe(true);

    await world.service.force();
    await world.after(update.READY_STALL_MS);
    expect(world.mails).toHaveLength(2);
  });

  it("a mail that cannot be sent is logged and not tried every round; without a mailer the log still says it", async () => {
    world.mailBroken = true;
    world.put("result.json", failed);
    await world.after(0);
    await world.after(0);
    expect(world.logged.filter((line) => line.includes("mail is down"))).toHaveLength(1);

    await world.restart({ mailAdmin: undefined });
    world.put("result.json", { ...failed, at: START + 9 });
    await world.after(0);
    expect(world.logged.filter((line) => line.includes("the update to 8.4 failed"))).toHaveLength(2);
    expect(world.logged.filter((line) => line.includes("a round failed"))).toEqual([]);
  });
});
