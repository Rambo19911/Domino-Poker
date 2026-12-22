import { randomUUID } from "node:crypto";

import type { update } from "@domino-poker/shared";

import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { Mailed, UpdateFiles } from "./UpdateFiles.js";
import { decideUpdatePhase, type UpdateTimes } from "./updatePolicy.js";

/**
 * The server's part of an update (07-contract.md): every few seconds, and when a
 * match starts or ends, it looks at what waits, asks `decideUpdatePhase`, and
 * leaves the updater the answer. From the answer follow the notice players see and
 * whether a new game may start. Without a directory it sleeps: it knows the
 * version, allows every game and does nothing else.
 *
 * The decision in memory is the one that counts; the file is for the updater and
 * for the next process, so a crash in the countdown does not start it anew.
 */

export const UPDATE_TICK_MS = 5_000;

export interface UpdateServiceDeps {
  /** `undefined`: `UPDATE_DIR` is not set and the service sleeps. */
  readonly files: UpdateFiles | undefined;
  /** The version this server runs. */
  readonly version: string;
  readonly times: UpdateTimes;
  readonly clock: Clock;
  /** People at tables where a game is on, disconnected ones included. */
  readonly activeHumans: () => number;
  /** Whether a Weekly Cup is in check-in or running. Asked only while a release waits. */
  readonly blackout: () => Promise<boolean>;
  /** Writes to the admin; `undefined` where there is no mailer or no address. */
  readonly mailAdmin: ((subject: string, text: string) => Promise<void>) | undefined;
  readonly log: (line: string) => void;
  /** A test gives its own to run the rounds by hand. */
  readonly startLoop?: typeof startWakeLoop;
}

/** All an admin's page shows. */
export interface UpdateAdminView {
  /** `false`: `UPDATE_DIR` is not set; nothing here will ever change. */
  readonly enabled: boolean;
  readonly version: string;
  readonly serverNow: number;
  readonly phase: update.UpdatePhase;
  /** When the phase began; `null` when idle. */
  readonly since: number | null;
  readonly deadline: number | null;
  readonly forced: boolean;
  readonly pending: update.PendingRelease | null;
  readonly activeHumans: number;
  /** Where a rollback would go; `null` when nowhere. */
  readonly previousVersion: string | null;
  readonly lastResult: update.UpdateResult | null;
  /** A pressed "cancel" or "rollback" the updater has not carried out yet. */
  readonly command: update.UpdateCommand | null;
}

/** What there is to show while nothing waits. */
const IDLE = { phase: "idle", since: null, deadline: null, forced: false } as const;

export class UpdateService {
  private readonly startedAt: number;
  private decision: update.UpdateDecision | null = null;
  /** The decision as the file has it. */
  private saved = "null";
  /** The release an admin pressed "now" for, until the next round has seen it. */
  private forced: string | undefined;
  private trouble: string | undefined;
  private loop: WakeLoop | undefined;
  private stopped = false;

  constructor(private readonly deps: UpdateServiceDeps) {
    this.startedAt = deps.clock();
  }

  /** Goes on from the last process's decision. Resolves after the first round, so nobody is told what is no longer so. */
  async start(): Promise<void> {
    const { files } = this.deps;
    if (files === undefined) {
      return;
    }
    this.decision = files.decision();
    this.saved = JSON.stringify(this.decision);
    await this.round(files);
    this.loop = (this.deps.startLoop ?? startWakeLoop)(() => this.round(files), UPDATE_TICK_MS);
  }

  /** From here on no game starts. Resolves when the round under way is done. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.loop?.stop();
  }

  /** A match started or ended. The round comes after whatever is being done to the match now. */
  nudge(): void {
    setImmediate(() => this.loop?.kick());
  }

  mayStartGame(): boolean {
    return !this.stopped && this.notice() === null;
  }

  status(): update.UpdateStatus {
    return { version: this.deps.version, serverNow: this.deps.clock(), notice: this.notice() };
  }

  // ---- the admin ----

  view(): UpdateAdminView {
    const { files, version, clock, activeHumans } = this.deps;
    const result = files?.result() ?? null;
    const { phase, since, deadline, forced } = this.decision ?? IDLE;
    return {
      enabled: files !== undefined,
      version,
      serverNow: clock(),
      phase,
      since,
      deadline,
      forced,
      pending: this.waiting(),
      activeHumans: activeHumans(),
      previousVersion: result?.previousVersion ?? null,
      lastResult: result,
      command: this.unansweredCommand()
    };
  }

  /** "Install now": a short countdown, or at once if nobody plays; it also passes a cup. `false` if nothing waits. */
  async force(): Promise<boolean> {
    const pending = this.waiting();
    if (this.deps.files === undefined || pending === null) {
      return false;
    }
    this.forced = pending.id;
    await this.round(this.deps.files);
    return true;
  }

  /** Asks the updater to drop the waiting release. `false` if nothing waits. */
  cancel(): boolean {
    return this.waiting() !== null && this.command("cancel");
  }

  /** Asks the updater to go back to the release before. `false` if there is none. */
  rollback(): boolean {
    return (this.deps.files?.result()?.previousVersion ?? null) !== null && this.command("rollback");
  }

  /** Pressed twice it is still one command. */
  private command(kind: update.UpdateCommand["kind"]): boolean {
    if (this.unansweredCommand()?.kind !== kind) {
      this.deps.files?.writeCommand({ id: randomUUID(), kind, at: this.deps.clock() });
      this.deps.log(`[update] an admin asked for: ${kind}`);
    }
    return true;
  }

  private unansweredCommand(): update.UpdateCommand | null {
    const command = this.deps.files?.command() ?? null;
    return command?.id === this.deps.files?.result()?.commandId ? null : command;
  }

  /** The release that waits, if it is not the one that runs. */
  private waiting(): update.PendingRelease | null {
    const pending = this.deps.files?.pending() ?? null;
    return pending?.version === this.deps.version ? null : pending;
  }

  private notice(): update.UpdateNotice | null {
    const { decision } = this;
    if (decision?.phase !== "countdown" && decision?.phase !== "ready") {
      return null;
    }
    return { phase: decision.phase, version: decision.version, deadline: decision.deadline ?? decision.since };
  }

  // ---- a round ----

  private async round(files: UpdateFiles): Promise<void> {
    try {
      // The cup is asked first and the queue read again after it: from there to the decision nothing can come between.
      const waited = this.waiting() !== null;
      const blackout = waited && (await this.deps.blackout());
      this.decide(files, waited ? files.pending() : null, blackout);
      this.tellAdmin(files);
      this.trouble = undefined;
    } catch (error) {
      const trouble = error instanceof Error ? error.message : String(error);
      if (this.trouble !== trouble) {
        this.trouble = trouble;
        this.deps.log(`[update] a round failed: ${trouble}`);
      }
    }
  }

  private decide(files: UpdateFiles, pending: update.PendingRelease | null, blackout: boolean): void {
    const { version, times, clock, activeHumans, log } = this.deps;
    const before = (this.decision ?? IDLE).phase;
    const force = pending !== null && pending.id === this.forced;
    this.forced = undefined;
    this.decision = decideUpdatePhase({
      pending,
      runningVersion: version,
      current: this.decision,
      activeHumans: activeHumans(),
      blackout,
      force,
      now: clock(),
      aliveSince: this.startedAt,
      times
    });
    const { phase } = this.decision ?? IDLE;
    if (phase !== before) {
      log(`[update] ${before} -> ${phase}${this.decision === null ? "" : ` (${this.decision.version})`}`);
    }
    const decided = JSON.stringify(this.decision);
    if (decided !== this.saved) {
      files.writeDecision(this.decision);
      this.saved = decided;
    }
  }

  // ---- what the admin is written about ----

  private tellAdmin(files: UpdateFiles): void {
    const { decision } = this;
    const result = files.result();
    if (result?.outcome === "failed") {
      this.tellOnce(files, "failed", `${result.version}@${result.at}`, `the update to ${result.version} failed`, [
        `The server runs ${this.deps.version}.`,
        `Reason: ${result.reason ?? "not given"}`,
        "The release is no longer waiting; the next deploy tries again."
      ]);
    }
    if (decision?.phase === "stalled") {
      this.tellOnce(files, "stalled", `${decision.pendingId}@${decision.since}`, `the update to ${decision.version} is stuck`, [
        `The server (${this.deps.version}) was ready for it, but the updater did not come. Games are allowed again.`,
        "Check the updater service on the server, then press \"Install now\" on the admin page or deploy again."
      ]);
    }
  }

  /** Noted before it is sent: a mailer that is down costs one mail, not one attempt every round. */
  private tellOnce(files: UpdateFiles, kind: keyof Mailed, event: string, what: string, text: readonly string[]): void {
    const mailed = files.mailed() ?? { failed: null, stalled: null };
    if (mailed[kind] === event) {
      return;
    }
    files.writeMailed({ ...mailed, [kind]: event });
    this.deps.log(`[update] ${what}. ${text.join(" ")}`);
    this.deps.mailAdmin?.(`Domino Poker: ${what}`, text.join("\n\n")).catch((error: unknown) => {
      this.deps.log(`[update] the admin could not be written to: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
}
