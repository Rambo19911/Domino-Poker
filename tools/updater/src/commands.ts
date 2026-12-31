/** The command line, without the machine: arguments in, one text out. */
import { cancel, enqueue, rollback } from "./queue.ts";
import type { Clock, Queued } from "./queue.ts";
import type { Releases } from "./releases.ts";
import { isVersion } from "./shapes.ts";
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

/** `null`: these are not this command's arguments. */
type Run = (rest: string[], target: Target) => string | null;

const alone = (run: (target: Target) => string): Run => (rest, target) => (rest.length === 0 ? run(target) : null);

const COMMANDS = new Map<string | undefined, Run>([
  ["enqueue", put],
  ["cancel", alone(takeOut)],
  ["rollback", alone(({ store, releases, clock }) => told(store, rollback(store, releases, clock)))],
  ["status", alone(status)]
]);

export function runCommand([name, ...rest]: string[], target: Target): string {
  const text = COMMANDS.get(name)?.(rest, target) ?? null;
  if (text === null) {
    throw new Error(USAGE);
  }
  return text;
}

function put([version, ...flags]: string[], { store, releases, clock }: Target): string | null {
  const emergency = flags.join(" ") === "--emergency";
  if (!isVersion(version) || (flags.length > 0 && !emergency)) {
    return null;
  }
  return told(store, enqueue(store, releases, clock, { version, emergency }));
}

function takeOut({ store }: Target): string {
  const cancelled = cancel(store);
  return cancelled === null ? "nothing was waiting" : `${cancelled.version} no longer waits`;
}

function told(store: Store, queued: Queued): string {
  if (queued.pending !== null) {
    const { version, emergency, id } = queued.pending;
    return `${version} waits${emergency ? " as an emergency" : ""} (id ${id})`;
  }
  const { version, dropped } = queued;
  const state = store.readSwitching() === null ? "already runs" : "is being put on already";
  return `${version} ${state}, nothing was queued${dropped === null ? "" : `; ${dropped.version} no longer waits`}`;
}

const when = (time: number): string => new Date(time).toISOString();

function status({ store, releases }: Target): string {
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
