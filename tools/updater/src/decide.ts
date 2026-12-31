/** What the updater does, given what it sees. No clock, no disk, no network. */
import type { Command, Decision, Pending, Switching } from "./shapes.ts";

/** So many refused connections in a row mean that the game server does not run, so nobody plays. */
export const REFUSALS_TO_SWITCH = 3;
export const RELEASES_KEPT = 3;

export interface Seen {
  switching: Switching | null;
  /** The release that runs. */
  current: string | null;
  pending: Pending | null;
  decision: Decision | null;
  command: Command | null;
  /** The last command that was carried out. */
  lastCommandId: string | null;
  /** Checks in a row in which the game server refused the connection. */
  refusals: number;
}

export type Action =
  | { kind: "nothing" }
  | { kind: "resume"; switching: Switching }
  | { kind: "command"; command: Command }
  | { kind: "drop"; pending: Pending }
  | { kind: "switch"; pending: Pending };

export function nextAction({ switching, current, pending, decision, command, lastCommandId, refusals }: Seen): Action {
  if (switching !== null) {
    return { kind: "resume", switching };
  }
  if (command !== null && command.id !== lastCommandId) {
    return { kind: "command", command };
  }
  if (pending !== null && pending.version === current) {
    return { kind: "drop", pending };
  }
  if (pending !== null && (isReady(decision, pending) || refusals >= REFUSALS_TO_SWITCH)) {
    return { kind: "switch", pending };
  }
  return { kind: "nothing" };
}

function isReady(decision: Decision | null, pending: Pending): boolean {
  return decision?.phase === "ready" && decision.pendingId === pending.id;
}

/** A newer release takes the place of the waiting one; the players' wait does not begin again. */
export function supersede(waiting: Pending | null, next: Omit<Pending, "firstPendingAt">, now: number): Pending {
  return {
    ...next,
    emergency: next.emergency || waiting?.emergency === true,
    firstPendingAt: waiting?.firstPendingAt ?? now
  };
}

/** Negative when `a` is older; 8.10 is after 8.9. */
export function compareVersions(a: string, b: string): number {
  const [aMajor = 0, aMinor = 0] = a.split(".").map(Number);
  const [bMajor = 0, bMinor = 0] = b.split(".").map(Number);
  return aMajor - bMajor || aMinor - bMinor;
}

/**
 * The release a rollback goes to after `to` was put on. After a rollback there is none:
 * otherwise a second press of the button would bring the bad release back.
 */
export function previousAfter({ from, to, known }: { from: string | null; to: string; known: string | null }): string | null {
  if (from === null || from === to) {
    return known;
  }
  return compareVersions(from, to) < 0 ? from : null;
}

export function releasesToDelete(onDisk: string[], needed: (string | null)[]): string[] {
  return [...onDisk]
    .sort((a, b) => compareVersions(b, a))
    .slice(RELEASES_KEPT)
    .filter((version) => !needed.includes(version));
}

/** One HTTP request: an answer, a refused connection (no process listens), or nothing in time. */
export type Reply = { status: number; body: string } | "refused" | "silent";

export interface Answers {
  health: Reply;
  update: Reply;
  web: Reply;
}

/** Why the services do not count as up, or `null` when they do. Without `version` any version will do. */
export function healthProblem({ health, update, web }: Answers, version: string | null): string | null {
  if (!isStatus(health, 200)) {
    return `/health: ${described(health)}`;
  }
  if (version !== null) {
    if (!isStatus(update, 200)) {
      return `/update/status: ${described(update)}`;
    }
    const running = servedVersion(update.body);
    if (running !== version) {
      return `/update/status: version ${running ?? "unknown"} instead of ${version}`;
    }
  }
  return typeof web === "object" && web.status < 500 ? null : `web client: ${described(web)}`;
}

function isStatus(reply: Reply, status: number): reply is { status: number; body: string } {
  return typeof reply === "object" && reply.status === status;
}

const described = (reply: Reply): string => (typeof reply === "object" ? String(reply.status) : reply);

function servedVersion(body: string): string | null {
  try {
    return String(JSON.parse(body).version);
  } catch {
    return null;
  }
}
