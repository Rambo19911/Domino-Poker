import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Reply } from "../src/decide.ts";
import type { Releases } from "../src/releases.ts";
import type { Decision, Phase } from "../src/shapes.ts";
import { Store } from "../src/store.ts";
import { Updater } from "../src/updater.ts";
import type { Host } from "../src/updater.ts";

/** What SIGKILL looks like from inside: the updater simply stops at some effect. */
export class Killed extends Error {}

/**
 * A server in memory: releases, the `current` link, and the services that run whatever the
 * link led to when they were restarted. The update/*.json files are real, in a temporary
 * directory. `killAt` stops the updater at its n-th effect, before or after it took place.
 */
export class World {
  readonly files = new Store(mkdtempSync(join(tmpdir(), "updater-")), (line) => this.log.push(line));
  readonly log: string[] = [];
  onDisk = ["8.1", "8.2", "8.3", "8.4"];
  link: string | null = "8.3";
  /** What the services run; `null`: they do not run at all. */
  running: string | null = "8.3";
  broken = new Set<string>();
  restarts = 0;
  restartError: string | null = null;
  time = 1_000_000;
  effects = 0;
  killAt: { effect: number; when: "before" | "after" } | null = null;
  shared: string[] = [];
  /** What the game server decides about whatever waits, before every turn. */
  decides: Phase | null = null;
  private dead = false;
  private ids = 0;

  private effect<T>(run: () => T): T {
    this.effects += 1;
    const dies = this.killAt?.effect === this.effects ? this.killAt.when : null;
    this.dead ||= dies === "before";
    if (this.dead) {
      throw new Killed();
    }
    const value = run();
    if (dies === "after") {
      this.dead = true;
      throw new Killed();
    }
    return value;
  }

  readonly releases: Releases = {
    current: () => this.link,
    pointTo: (version) => this.effect(() => void (this.link = version)),
    has: (version) => this.onDisk.includes(version),
    builtAt: (version) => Number(version.split(".")[1]) * 1000,
    list: () => [...this.onDisk],
    remove: (version) => this.effect(() => void (this.onDisk = this.onDisk.filter((kept) => kept !== version))),
    shareStatic: (from, to) => this.effect(() => void this.shared.push(`${from}>${to}`))
  };

  readonly host: Host = {
    now: () => this.time,
    sleep: async (ms) => void (this.time += ms),
    newId: () => `id-${(this.ids += 1)}`,
    log: (line) => void this.log.push(line),
    restartServices: async () =>
      this.effect(() => {
        if (this.restartError !== null) {
          throw new Error(this.restartError);
        }
        this.restarts += 1;
        this.running = this.link !== null && !this.broken.has(this.link) ? this.link : null;
      }),
    // Changes nothing, so a kill here is the same as one after the effect before it.
    get: async (url) => this.reply(url)
  };

  private reply(url: string): Reply {
    if (this.running === null) {
      return "refused";
    }
    return { status: 200, body: url.endsWith("/update/status") ? JSON.stringify({ version: this.running }) : "" };
  }

  /** The store with every write counted as an effect. */
  private killableStore(): Store {
    const effect = <T>(run: () => T): T => this.effect(run);
    return new Proxy(this.files, {
      get(target, name) {
        const member = Reflect.get(target, name) as unknown;
        if (typeof member !== "function") {
          return member;
        }
        const call = member.bind(target) as (...args: unknown[]) => unknown;
        return /^(write|remove)/.test(String(name)) ? (...args: unknown[]) => effect(() => call(...args)) : call;
      }
    });
  }

  /** A new process: a killed one does nothing more. */
  updater(): Updater {
    this.dead = false;
    return new Updater({ store: this.killableStore(), releases: this.releases, host: this.host });
  }

  /** The game server's part: it decides about whatever waits. */
  decide(phase: Phase): void {
    const pending = this.files.readPending();
    if (pending !== null) {
      const decision: Decision = {
        pendingId: pending.id,
        version: pending.version,
        phase,
        deadline: null,
        forced: false,
        since: this.time
      };
      this.files.write("decision", decision);
    }
  }

  /** Runs `updater` for `ticks` turns, five seconds apart. */
  async run(ticks: number, updater = this.updater()): Promise<void> {
    for (let tick = 0; tick < ticks; tick += 1) {
      if (this.decides !== null) {
        this.decide(this.decides);
      }
      await updater.tick();
      this.time += 5_000;
    }
  }
}
