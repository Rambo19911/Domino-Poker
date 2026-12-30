import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { constants, getPriority } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";

import { afterEach, describe, expect, it } from "vitest";

import { startComputeProcess, type ComputeProcess } from "../../src/compute/computeProcess.js";
import type { Job } from "../../src/compute/jobs.js";
import { workOut } from "../../src/compute/work.js";

/** The built one: Node does not find the sources of the server by their names in the code. After a change: `npm run build:server`. */
const BUILT = new URL("../../dist/compute/child.js", import.meta.url);
const HELPER = new URL("./helper.mjs", import.meta.url);

const medium: Job = { kind: "strongBot", given: { level: "medium", game: { gameId: "day", seed: "bots-1", numberOfRounds: 1, dealers: [2] } } };
/** The four end with -10, 10, 0 and 20. A bot of the server in the first seat has 30 there. */
const BY_MEDIUM = -10;
/** Takes some twenty seconds. */
const epic: Job = { kind: "strongBot", given: { level: "epic", game: { gameId: "day", seed: "bots-9", numberOfRounds: 7 } } };
/** What only the helper knows. */
const helps = (kind: string, given?: unknown): Job => ({ kind, given }) as unknown as Job;

const started: { kill(): void }[] = [];
afterEach(() => started.splice(0).forEach((each) => each.kill()));

describe("the process that computes", () => {
  function start(script: URL): ComputeProcess {
    const made = startComputeProcess(script);
    started.push(made);
    return made;
  }

  it("works out what the game comes to here as well, one job after another", async () => {
    const child = start(BUILT);
    await child.ready;
    expect([await workOut(medium, async () => undefined), await child.compute(medium), await child.compute(medium)]).toEqual([BY_MEDIUM, BY_MEDIUM, BY_MEDIUM]);
  }, 60_000);

  it("ends with an error in its job, and its last job has no result", async () => {
    const child = start(BUILT);
    await child.ready;
    await expect(child.compute({ kind: "strongBot", given: { ...medium.given, game: { ...medium.given.game, dealers: [9] } } })).rejects.toThrow("ended with 1");
  }, 60_000);

  it("has the lowest priority, little memory, and nothing of what the server knows", async () => {
    process.env.COMPUTE_TEST_SECRET = "secret";
    const child = start(HELPER);
    await child.ready;
    const facts = (await child.compute(helps("facts", 7))) as { given: number; priority: number; memoryMb: number; env: string[] };
    delete process.env.COMPUTE_TEST_SECRET;
    expect(facts.given).toBe(7);
    expect(facts.priority).toBe(constants.priority.PRIORITY_LOW);
    // The 256 are for what is old. What is young has some more: 24 on Windows, 192 on Linux. Without a limit it is thousands.
    expect(facts.memoryMb).toBeGreaterThanOrEqual(256);
    expect(facts.memoryMb).toBeLessThan(600);
    expect(facts.env).not.toContain("COMPUTE_TEST_SECRET");
  }, 60_000);

  it("says how it ended, before a job, in it and when it is killed", async () => {
    const child = start(HELPER);
    await child.ready;
    await expect(child.compute(helps("die", 3))).rejects.toThrow("ended with 3");
    // Given to one that is gone already.
    await expect(child.compute(medium)).rejects.toThrow("ended with 3");

    const killed = start(HELPER);
    killed.kill();
    await expect(killed.ready).rejects.toThrow("ended with SIGKILL");

    const none = start(new URL("./there-is-none.mjs", import.meta.url));
    await expect(none.ready).rejects.toThrow("ended with 1");
  }, 60_000);

  it("says so when the computer has no room for it, and the server keeps its own priority", async () => {
    const [node, priority] = [process.execPath, getPriority()];
    process.execPath = "/there/is/none";
    const none = start(HELPER);
    process.execPath = node;
    await expect(none.ready).rejects.toThrow("ENOENT");
    await expect(none.compute(medium)).rejects.toThrow("ENOENT");
    expect(getPriority()).toBe(priority);
  });
});

describe("the built process in the middle of a job", () => {
  async function busy(): Promise<ChildProcess> {
    const child = fork(BUILT, { stdio: ["ignore", "ignore", "inherit", "ipc"] });
    started.push(child);
    await once(child, "message");
    child.send(epic);
    await sleep(500);
    return child;
  }

  it("ends by itself when the server is gone", async () => {
    const child = await busy();
    const from = performance.now();
    child.disconnect();
    expect(await once(child, "exit")).toEqual([0, null]);
    // A bid is worked out in one piece, up to a second or two.
    expect(performance.now() - from).toBeLessThan(10_000);
  }, 60_000);

  it.skipIf(process.platform === "win32")("goes on with its job when systemd tells it to stop", async () => {
    const child = await busy();
    child.kill("SIGTERM");
    child.kill("SIGINT");
    await sleep(3_000);
    expect([child.exitCode, child.signalCode]).toEqual([null, null]);
  }, 60_000);
});
