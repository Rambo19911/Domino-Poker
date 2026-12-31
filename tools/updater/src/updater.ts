import { healthProblem, nextAction, previousAfter, releasesToDelete } from "./decide.ts";
import type { Reply } from "./decide.ts";
import { cancel, rollback } from "./queue.ts";
import type { Clock } from "./queue.ts";
import type { Releases } from "./releases.ts";
import type { Command, Pending, Result, Switching } from "./shapes.ts";
import type { Store } from "./store.ts";

const SERVER = "http://127.0.0.1:4000";
const WEB = "http://127.0.0.1:3000";
/** How long a release may take to come up. */
const HEALTH_LIMIT_MS = 60_000;
const HEALTH_INTERVAL_MS = 1_000;

/** Everything outside the updater's own files. */
export interface Host extends Clock {
  sleep(ms: number): Promise<void>;
  log(line: string): void;
  /** Restarts the game server, the web client and the admin portal; throws when it may not. */
  restartServices(): Promise<void>;
  get(url: string): Promise<Reply>;
}

export interface Parts {
  store: Store;
  releases: Releases;
  host: Host;
}

export class Updater {
  private readonly store: Store;
  private readonly releases: Releases;
  private readonly host: Host;
  private refusals = 0;

  constructor({ store, releases, host }: Parts) {
    this.store = store;
    this.releases = releases;
    this.host = host;
  }

  /** One turn. All that must outlive it is on the disk, so a new updater goes on where a killed one stopped. */
  async tick(): Promise<void> {
    const switching = this.store.readSwitching();
    const pending = this.store.readPending();
    const action = nextAction({
      switching,
      current: this.releases.current(),
      pending,
      decision: this.store.readDecision(),
      command: this.store.readCommand(),
      lastCommandId: this.store.readResult()?.commandId ?? null,
      refusals: await this.countRefusals(switching === null && pending !== null)
    });
    switch (action.kind) {
      case "resume":
        this.host.log(`going on with the interrupted switch to ${action.switching.to} (${action.switching.stage})`);
        return this.switchOver(action.switching);
      case "command":
        return this.carryOut(action.command);
      case "drop":
        this.host.log(`${action.pending.version} runs already and no longer waits`);
        return this.store.removePending(action.pending.id);
      case "switch":
        return this.begin(action.pending);
      case "nothing":
    }
  }

  private async countRefusals(matters: boolean): Promise<number> {
    const refused = matters && (await this.host.get(`${SERVER}/health`)) === "refused";
    this.refusals = refused ? this.refusals + 1 : 0;
    return this.refusals;
  }

  private async begin({ id, version }: Pending): Promise<void> {
    if (!this.releases.has(version)) {
      this.record({ version, outcome: "failed", reason: `${version} is not in releases/` });
      this.store.removePending(id);
      return;
    }
    const from = this.releases.current();
    this.host.log(`switching ${from ?? "nothing"} -> ${version}`);
    await this.switchOver({ id, from, to: version, stage: "forward", reason: null });
  }

  private async switchOver(switching: Switching): Promise<void> {
    if (switching.stage === "back") {
      return this.goBack(switching);
    }
    const problem = switching.stage === "forward" ? await this.goForward(switching) : null;
    const reason = problem ?? (await this.waitUntilUp(switching.to));
    if (reason !== null) {
      this.host.log(`${switching.to}: ${reason}`);
      return this.goBack({ ...switching, stage: "back", reason });
    }
    const { from, to } = switching;
    const previousVersion = previousAfter({ from, to, known: this.store.readResult()?.previousVersion ?? null });
    this.finish(switching, { version: to, outcome: "applied", reason: null, previousVersion });
  }

  /** Returns why it did not work, or `null`. */
  private async goForward(switching: Switching): Promise<string | null> {
    const { from, to } = switching;
    this.store.write("switching", switching);
    if (from !== null) {
      this.nicety("the old page files", () => this.releases.shareStatic(from, to));
    }
    this.releases.pointTo(to);
    const problem = await this.restart();
    if (problem === null) {
      this.store.write("switching", { ...switching, stage: "checking" });
    }
    return problem;
  }

  private async goBack(switching: Switching): Promise<void> {
    const { from, to, reason } = switching;
    this.store.write("switching", switching);
    if (from === null) {
      return this.finish(switching, { version: to, outcome: "failed", reason: `${to}: ${reason}; it is not known what ran before` });
    }
    this.releases.pointTo(from);
    const problem = (await this.restart()) ?? (await this.waitUntilUp(null));
    const end = problem === null ? `${from} runs again` : `${from}: ${problem}`;
    this.finish(switching, { version: to, outcome: "failed", reason: `${to}: ${reason}; ${end}` });
  }

  private async restart(): Promise<string | null> {
    try {
      await this.host.restartServices();
      return null;
    } catch (error) {
      return `the restart failed: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  /** Waits for the services, running `version` (`null`: any); returns the last problem when they do not come up in time. */
  private async waitUntilUp(version: string | null): Promise<string | null> {
    const limit = this.host.now() + HEALTH_LIMIT_MS;
    for (;;) {
      const [health, update, web] = [
        await this.host.get(`${SERVER}/health`),
        await this.host.get(`${SERVER}/update/status`),
        await this.host.get(`${WEB}/`)
      ];
      const problem = healthProblem({ health, update, web }, version);
      if (problem === null) {
        return null;
      }
      if (this.host.now() >= limit) {
        return `not up after ${HEALTH_LIMIT_MS / 1000} s, ${problem}`;
      }
      await this.host.sleep(HEALTH_INTERVAL_MS);
    }
  }

  /** `switching.json` goes last: until then a new updater comes here again. */
  private finish({ id }: Switching, end: Work): void {
    this.record(end);
    this.store.removePending(id);
    if (end.outcome === "applied") {
      this.deleteOldReleases();
    }
    this.store.remove("switching");
    this.host.log(`${end.version}: ${end.outcome}${end.reason === null ? "" : ` - ${end.reason}`}`);
  }

  private deleteOldReleases(): void {
    const needed = [
      this.releases.current(),
      this.store.readResult()?.previousVersion ?? null,
      this.store.readPending()?.version ?? null
    ];
    for (const version of releasesToDelete(this.releases.list(), needed)) {
      this.nicety(`deleting the old release ${version}`, () => this.releases.remove(version));
    }
  }

  /** Work the switch does not depend on: a failure is logged and the switch goes on. */
  private nicety(what: string, run: () => void): void {
    try {
      run();
      this.host.log(`${what}: done`);
    } catch (error) {
      this.host.log(`${what}: ${String(error)}`);
    }
  }

  private carryOut({ id, kind }: Command): void {
    this.host.log(`command ${kind} (${id})`);
    try {
      if (kind === "cancel") {
        this.cancelWaiting(id);
      } else {
        rollback(this.store, this.releases, this.host, `rollback-${id}`);
        this.answer(id);
      }
    } catch (error) {
      this.record({ version: this.running(), outcome: "failed", reason: (error as Error).message, commandId: id });
    }
  }

  private cancelWaiting(commandId: string): void {
    const cancelled = cancel(this.store);
    this.record({
      version: cancelled?.version ?? this.running(),
      outcome: "cancelled",
      reason: cancelled === null ? "nothing was waiting" : null,
      commandId
    });
  }

  /** The command only put work in: the last result stays and names the command as done. */
  private answer(commandId: string): void {
    const last = this.store.readResult();
    if (last !== null) {
      this.store.write("result", { ...last, commandId });
    }
  }

  private running(): string {
    return this.releases.current() ?? "0.0";
  }

  /** What `work` does not name stays as the last result had it. */
  private record(work: Work): void {
    const last = this.store.readResult();
    this.store.write("result", {
      previousVersion: last?.previousVersion ?? null,
      commandId: last?.commandId ?? null,
      ...work,
      at: this.host.now()
    });
  }
}

type Work = Pick<Result, "version" | "outcome" | "reason"> & Partial<Pick<Result, "commandId" | "previousVersion">>;
