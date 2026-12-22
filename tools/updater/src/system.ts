/** The real machine: clock, services, network, disk. */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import type { Reply } from "./decide.ts";
import { DiskReleases } from "./releases.ts";
import { Store } from "./store.ts";
import type { Host, Parts } from "./updater.ts";

const ROOT = "/opt/domino-poker";
/**
 * The one command /etc/sudoers.d/domino-updater allows, word for word (deploy/release/setup.sh).
 * systemd waits for every service to stop: longer than the longest TimeoutStopSec.
 */
const RESTART = ["-n", "/usr/bin/systemctl", "restart", "domino-poker", "domino-web", "domino-admin"];
const RESTART_LIMIT_MS = 120_000;
const ANSWER_LIMIT_MS = 5_000;

const run = promisify(execFile);

export async function request(url: string, limitMs = ANSWER_LIMIT_MS): Promise<Reply> {
  try {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(limitMs) });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause;
    return cause?.code === "ECONNREFUSED" ? "refused" : "silent";
  }
}

export function system(log: (line: string) => void): Parts {
  const host: Host = {
    now: Date.now,
    newId: randomUUID,
    sleep: (ms) => sleep(ms),
    log,
    get: (url) => request(url),
    restartServices: async () => void (await run("sudo", RESTART, { timeout: RESTART_LIMIT_MS }))
  };
  return { host, store: new Store(join(ROOT, "update"), log), releases: new DiskReleases(ROOT) };
}
