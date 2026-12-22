import type { AdminUpdate, Pending, UpdateResult } from "../lib/update";

/**
 * The update page's answers as `GET /admin/update` sends them. The server's own
 * test parses every fixture here with the schema it parses its answer with
 * (apps/server/test/update/updateAdminContract.test.ts).
 */

const MIN = 60_000;
/** 20:00 in Riga. */
export const NOW = Date.UTC(2026, 11, 21, 18, 0);

export const waiting = (more: Partial<Pending> = {}): Pending => ({
  id: "p1",
  version: "8.4",
  emergency: false,
  builtAt: NOW - 20 * MIN,
  firstPendingAt: NOW - 15 * MIN,
  ...more
});

export const result = (more: Partial<UpdateResult> = {}): UpdateResult => ({
  version: "8.3",
  outcome: "applied",
  at: NOW - 600 * MIN,
  reason: null,
  commandId: null,
  previousVersion: "8.2",
  ...more
});

export function updateOf(more: Partial<AdminUpdate> = {}): AdminUpdate {
  return {
    enabled: true,
    version: "8.3",
    serverNow: NOW,
    phase: "idle",
    since: null,
    deadline: null,
    forced: false,
    pending: null,
    activeHumans: 0,
    previousVersion: "8.2",
    lastResult: result(),
    command: null,
    nightAt: null,
    countdownMs: 10 * MIN,
    forceCountdownMs: 2 * MIN,
    timeZone: "Europe/Riga",
    history: [],
    ...more
  };
}

const waits = { pending: waiting(), nightAt: Date.UTC(2026, 11, 22, 2) } as const;

export const IDLE = updateOf();
export const OFF = updateOf({ enabled: false, previousVersion: null, lastResult: null });
export const ARRIVED = updateOf(waits);
export const QUIET = updateOf({ ...waits, phase: "quiet", since: NOW - 15 * MIN, activeHumans: 3 });
export const BLOCKED = updateOf({ ...waits, phase: "blocked", since: NOW - 15 * MIN, activeHumans: 12 });
export const COUNTDOWN = updateOf({ ...waits, phase: "countdown", since: NOW - 3 * MIN, deadline: NOW + 7 * MIN, activeHumans: 2 });
export const READY = updateOf({ ...waits, phase: "ready", since: NOW, deadline: NOW });
export const STALLED = updateOf({ ...waits, phase: "stalled", since: NOW - MIN, activeHumans: 1 });
export const FAILED = updateOf({
  lastResult: result({ version: "8.4", outcome: "failed", at: NOW - MIN, reason: "8.4: not up after 60 s, /health answers 500; 8.3 runs again" })
});
export const ROLLING_BACK = updateOf({ command: { id: "c1", kind: "rollback", at: NOW - 4_000 } });
export const WITH_HISTORY = updateOf({
  history: [
    {
      version: "8.3",
      appliedAt: NOW - 600 * MIN,
      appliedWith: null,
      players: { new: ["**Classic Domino**: rooms for four"], fixes: ["The chat no longer jumps"], changes: [] },
      internal: { new: [], fixes: [], changes: ["Fees have an index"] }
    },
    { version: "8.2", appliedAt: NOW - 600 * MIN, appliedWith: "8.3", players: { new: [], fixes: [], changes: [] }, internal: { new: [], fixes: [], changes: [] } }
  ]
});

export const ALL_UPDATES = [IDLE, OFF, ARRIVED, QUIET, BLOCKED, COUNTDOWN, READY, STALLED, FAILED, ROLLING_BACK, WITH_HISTORY];
