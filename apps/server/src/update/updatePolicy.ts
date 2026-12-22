import { cup, update } from "@domino-poker/shared";

/**
 * When a waiting release may be switched to: one pure function from what waits,
 * what was decided before and what the server sees now to the next decision.
 * No clock, no disk, no timers. The table it follows is
 * docs/backend/update-service/02-update-flow.md, part 3, as corrected in 07.
 *
 *   idle, quiet, blocked   nobody plays -> ready; an emergency or an admin's
 *                          force -> countdown (short); the first night after the
 *                          release came -> countdown; otherwise quiet;
 *   countdown              nobody plays, or the deadline came -> ready;
 *   ready                  the updater does not come -> stalled;
 *   stalled                left only by a new release or an admin's force;
 *   any but stalled        a cup in check-in or running -> blocked, unless forced.
 *
 * "Idle" is `null`: there is nothing to decide about.
 */

type Decision = update.UpdateDecision;
type Phase = update.UpdatePhase;

export interface UpdateTimes {
  /** How long people are told before a planned restart. */
  readonly countdownMs: number;
  /** The same for an emergency and for an admin's force. */
  readonly emergencyMs: number;
  /** When games that do not end by themselves are counted down, as a clock in `timeZone` shows it. */
  readonly nightHour: number;
  readonly timeZone: string;
}

export interface PolicyInput {
  readonly pending: update.PendingRelease | null;
  /** A release of this very version is not waiting: it runs. */
  readonly runningVersion: string;
  /** The last decision, also one read back from disk after a crash. */
  readonly current: Decision | null;
  /** People at tables where a game is on. */
  readonly activeHumans: number;
  /** A Weekly Cup is in check-in or running. */
  readonly blackout: boolean;
  /** An admin has pressed "now" since the last decision. */
  readonly force: boolean;
  readonly now: number;
  /** When this process started: the updater is late only for a server that is there. */
  readonly aliveSince: number;
  readonly times: UpdateTimes;
}

type Next = Pick<Decision, "phase" | "deadline">;
/** What still holds of the last decision, for the release that waits now. */
type Standing = Next & Pick<Decision, "forced" | "since">;

export function decideUpdatePhase(input: PolicyInput): Decision | null {
  const { pending, now } = input;
  if (pending === null || pending.version === input.runningVersion) {
    return null;
  }
  const before = standing(input.current, pending, now);
  const forced = before.forced || input.force;
  const next = nextPhase(input, pending, before, forced);
  return {
    pendingId: pending.id,
    version: pending.version,
    phase: next.phase,
    deadline: next.deadline,
    forced,
    since: next.phase === before.phase ? before.since : now
  };
}

/**
 * A newer release takes over a countdown with its deadline, and `ready` with a
 * new wait for the updater. In any other phase it is decided about from the start.
 */
function standing(current: Decision | null, pending: update.PendingRelease, now: number): Standing {
  if (current?.pendingId === pending.id || current?.phase === "countdown") {
    return current;
  }
  return current?.phase === "ready" ? { ...current, since: now } : { phase: "idle", deadline: null, forced: false, since: now };
}

function nextPhase(input: PolicyInput, pending: update.PendingRelease, before: Standing, forced: boolean): Next {
  if (before.phase === "stalled" && !input.force) {
    return only("stalled");
  }
  if (input.blackout && !forced) {
    return only("blocked");
  }
  if (before.phase === "ready") {
    return updaterIsLate(input, before.since) ? only("stalled") : { phase: "ready", deadline: before.deadline };
  }
  if (before.phase === "countdown") {
    return countingDown(input, before.deadline);
  }
  return input.activeHumans === 0 ? only("ready") : waiting(input, pending, forced);
}

const only = (phase: Phase): Next => ({ phase, deadline: null });

function updaterIsLate({ now, aliveSince }: PolicyInput, since: number): boolean {
  return now - Math.max(since, aliveSince) >= update.READY_STALL_MS;
}

function countingDown({ activeHumans, force, now, times }: PolicyInput, told: number | null): Next {
  const promised = told ?? now + times.countdownMs;
  const deadline = force ? Math.min(promised, now + times.emergencyMs) : promised;
  return { phase: activeHumans === 0 || now >= deadline ? "ready" : "countdown", deadline };
}

function waiting({ now, times }: PolicyInput, pending: update.PendingRelease, forced: boolean): Next {
  if (forced || pending.emergency) {
    return { phase: "countdown", deadline: now + times.emergencyMs };
  }
  return now >= nightAfter(pending.firstPendingAt, times.nightHour, times.timeZone)
    ? { phase: "countdown", deadline: now + times.countdownMs }
    : only("quiet");
}

/** The first moment after `instant` when a clock in `timeZone` shows `hour`:00. */
export function nightAfter(instant: number, hour: number, timeZone: string): number {
  const today = cup.localTime(instant, timeZone);
  const nightOf = (day: number): number => cup.instantOf({ ...today, day, hour, minute: 0 }, timeZone);
  const tonight = nightOf(today.day);
  return tonight > instant ? tonight : nightOf(today.day + 1);
}
