/**
 * The files through which the game server and the updater talk (`update/*.json`), as the
 * updater reads them. The contract is `packages/shared/src/update/index.ts`; the updater
 * has no dependencies, so it checks them by hand, and test/shapes.test.ts proves that
 * both say the same about every field.
 */

export type Phase = "idle" | "blocked" | "quiet" | "countdown" | "ready" | "stalled";

/** `pending.json`: the one release that waits. */
export interface Pending {
  id: string;
  version: string;
  emergency: boolean;
  builtAt: number;
  firstPendingAt: number;
}

/** `decision.json`: what the game server decided about the waiting release. */
export interface Decision {
  pendingId: string;
  version: string;
  phase: Phase;
  deadline: number | null;
  forced: boolean;
  since: number;
}

/** `command.json`: an admin's button. */
export interface Command {
  id: string;
  kind: "cancel" | "rollback";
  at: number;
}

/** `result.json`: how the updater's last work ended. */
export interface Result {
  version: string;
  outcome: "applied" | "failed" | "cancelled";
  at: number;
  reason: string | null;
  commandId: string | null;
  previousVersion: string | null;
}

/**
 * `switching.json`: private to the updater, there only while it switches. The stage says
 * what a new updater has to do when the old one was killed:
 *   forward   `current` must lead to `to`, and the services must be restarted;
 *   checking  they were restarted: wait until `to` answers;
 *   back      `to` did not work (`reason`): `current` must lead to `from` again.
 */
export interface Switching {
  id: string;
  from: string | null;
  to: string;
  stage: "forward" | "checking" | "back";
  reason: string | null;
}

type Check = (value: unknown) => boolean;

const VERSION = /^\d{1,4}\.\d{1,4}$/;

/** A version is also a directory name, so nothing else is let in. */
export const isVersion = (value: unknown): value is string => typeof value === "string" && VERSION.test(value);

const isId: Check = (value) => typeof value === "string" && value !== "";
const isText: Check = (value) => typeof value === "string";
const isTime: Check = (value) => Number.isFinite(value);
const isFlag: Check = (value) => typeof value === "boolean";
const oneOf = (...words: string[]): Check => (value) => words.includes(value as string);
const orNull = (check: Check): Check => (value) => value === null || check(value);

/** Reads an object that has every field of `checks`, or `null`. Fields it does not know are left out. */
function reader<T>(checks: Record<keyof T & string, Check>): (value: unknown) => T | null {
  const fields = Object.entries<Check>(checks);
  return (value) => {
    if (typeof value !== "object" || value === null) {
      return null;
    }
    const given = value as Record<string, unknown>;
    if (!fields.every(([name, check]) => check(given[name]))) {
      return null;
    }
    return Object.fromEntries(fields.map(([name]) => [name, given[name]])) as T;
  };
}

export const parsePending = reader<Pending>({
  id: isId,
  version: isVersion,
  emergency: isFlag,
  builtAt: isTime,
  firstPendingAt: isTime
});

export const parseDecision = reader<Decision>({
  pendingId: isId,
  version: isVersion,
  phase: oneOf("idle", "blocked", "quiet", "countdown", "ready", "stalled"),
  deadline: orNull(isTime),
  forced: isFlag,
  since: isTime
});

export const parseCommand = reader<Command>({ id: isId, kind: oneOf("cancel", "rollback"), at: isTime });

export const parseResult = reader<Result>({
  version: isVersion,
  outcome: oneOf("applied", "failed", "cancelled"),
  at: isTime,
  reason: orNull(isText),
  commandId: orNull(isText),
  previousVersion: orNull(isVersion)
});

export const parseSwitching = reader<Switching>({
  id: isId,
  from: orNull(isVersion),
  to: isVersion,
  stage: oneOf("forward", "checking", "back"),
  reason: orNull(isText)
});
