/** The command line, without the machine: arguments in, one text out. */
import { cancel, enqueue, rollback } from "./queue.ts";
import type { Clock } from "./queue.ts";
import type { Releases } from "./releases.ts";
import { isVersion } from "./shapes.ts";
import type { Pending } from "./shapes.ts";
import type { Store } from "./store.ts";

const USAGE = `Usage: updater enqueue <version> [--emergency]
       updater cancel
       updater rollback
       updater status`;

interface Target {
  store: Store;
  releases: Releases;
  clock: Clock;
}

export function runCommand(args: string[], { store, releases, clock }: Target): string {
  const [name, version, flag] = args;
  if (name === "enqueue" && isVersion(version) && (flag === undefined || flag === "--emergency") && args.length <= 3) {
    return waits(enqueue(store, releases, clock, { version, emergency: flag !== undefined }));
  }
  if (args.length === 1) {
    switch (name) {
      case "cancel": {
        const cancelled = cancel(store);
        return cancelled === null ? "nothing was waiting" : `${cancelled.version} no longer waits`;
      }
      case "rollback":
        return waits(rollback(store, releases, clock));
      case "status":
        return status(store, releases);
    }
  }
  throw new Error(USAGE);
}

const waits = (pending: Pending): string =>
  `${pending.version} waits${pending.emergency ? " as an emergency" : ""} (id ${pending.id})`;
const when = (time: number): string => new Date(time).toISOString();

function status(store: Store, releases: Releases): string {
  const switching = store.readSwitching();
  const result = store.readResult();
  return [
    `running: ${releases.current() ?? "unknown"}`,
    `waiting: ${waiting(store)}`,
    ...(switching === null ? [] : [`switching: ${switching.from ?? "unknown"} -> ${switching.to} (${switching.stage})`]),
    `last work: ${lastWork(store)}`,
    `rollback goes to: ${result?.previousVersion ?? "nothing"}`
  ].join("\n");
}

function waiting(store: Store): string {
  const pending = store.readPending();
  if (pending === null) {
    return "nothing";
  }
  const decision = store.readDecision();
  const phase = decision?.pendingId === pending.id ? decision.phase : "nothing yet";
  return `${pending.version}${pending.emergency ? " (emergency)" : ""} since ${when(pending.firstPendingAt)}, the game server says: ${phase}`;
}

function lastWork(store: Store): string {
  const result = store.readResult();
  if (result === null) {
    return "none";
  }
  const why = result.reason === null ? "" : ` (${result.reason})`;
  return `${result.version} ${result.outcome} at ${when(result.at)}${why}`;
}
