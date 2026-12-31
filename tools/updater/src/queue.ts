/** What the command line and the admin's buttons do to `pending.json`. */
import { supersede } from "./decide.ts";
import type { Releases } from "./releases.ts";
import type { Pending } from "./shapes.ts";
import type { Store } from "./store.ts";

export interface Clock {
  now(): number;
  newId(): string;
}

/** What became of a request: the release waits, or it runs and there is nothing to wait for. */
export type Queued =
  | { pending: Pending }
  /** `dropped`: what waited until now. */
  | { pending: null; version: string; dropped: Pending | null };

/** The release that runs; during a switch the one it leads to. */
function inPlace(store: Store, releases: Releases): string | null {
  const switching = store.readSwitching();
  if (switching === null) {
    return releases.current();
  }
  return switching.stage === "back" ? switching.from : switching.to;
}

/** The release named last takes the one place in the queue, and only a release that does not run yet waits in it. */
export function enqueue(
  store: Store,
  releases: Releases,
  clock: Clock,
  { version, emergency, id = clock.newId() }: { version: string; emergency: boolean; id?: string }
): Queued {
  if (!releases.has(version)) {
    throw new Error(`${version} is not in releases/`);
  }
  const running = inPlace(store, releases);
  const queued = store.readPending();
  const waiting = queued?.version === running ? null : queued;
  if (version === running) {
    store.remove("pending");
    return { pending: null, version, dropped: waiting };
  }
  const next = { id, version, emergency, builtAt: releases.builtAt(version) };
  const pending = supersede(waiting, next, clock.now());
  store.write("pending", pending);
  return { pending };
}

/** Puts in the release that ran before. The same `id` twice is the same request. */
export function rollback(store: Store, releases: Releases, clock: Clock, id = clock.newId()): Queued {
  const version = store.readResult()?.previousVersion ?? null;
  if (version === null) {
    throw new Error("there is no release to go back to");
  }
  return enqueue(store, releases, clock, { version, emergency: true, id });
}

/** Takes out what waits, and returns it. */
export function cancel(store: Store): Pending | null {
  const switching = store.readSwitching();
  if (switching !== null) {
    throw new Error(`${switching.to} is being put on, it is too late to cancel; a rollback is possible afterwards`);
  }
  const pending = store.readPending();
  if (pending !== null) {
    store.removePending(pending.id);
  }
  return pending;
}
