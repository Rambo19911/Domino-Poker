import { update } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { decideUpdatePhase, nightAfter, type PolicyInput } from "../../src/update/updatePolicy.js";

type Decision = update.UpdateDecision;
type Pending = update.PendingRelease;

const MIN = 60_000;
/** Monday 2026-12-21 20:00 in Riga (UTC+2): the next night, 04:00, is eight hours away. */
const NOW = Date.UTC(2026, 11, 21, 18, 0);
const NIGHT = Date.UTC(2026, 11, 22, 2, 0);

const times = { countdownMs: 10 * MIN, emergencyMs: 2 * MIN, nightHour: 4, timeZone: "Europe/Riga" };
const pending: Pending = { id: "p1", version: "8.4", emergency: false, builtAt: NOW - MIN, firstPendingAt: NOW - MIN };

const decided = (phase: Decision["phase"], more: Partial<Decision> = {}): Decision => ({
  pendingId: "p1",
  version: "8.4",
  phase,
  deadline: null,
  forced: false,
  since: NOW - MIN,
  ...more
});

const decide = (more: Partial<PolicyInput> = {}): Decision | null =>
  decideUpdatePhase({
    pending,
    runningVersion: "8.3",
    current: null,
    activeHumans: 1,
    blackout: false,
    force: false,
    now: NOW,
    aliveSince: NOW - 60 * MIN,
    times,
    ...more
  });

const urgent = { pending: { ...pending, emergency: true } };
const successor: Pending = { ...pending, id: "p2", version: "8.5" };

describe("decideUpdatePhase", () => {
  describe("each row of the table: from, what is so, to", () => {
    const idle = null;
    const quiet = decided("quiet");
    const blocked = decided("blocked");
    const countdown = decided("countdown", { deadline: NOW + 5 * MIN });
    const ready = decided("ready", { deadline: NOW - 1 });
    const stalled = decided("stalled");
    const all = { idle, quiet, blocked, countdown, ready, stalled };

    it.each(Object.entries(all))("%s, nothing waits: idle", (_from, current) => {
      expect(decide({ current, pending: null })).toBeNull();
    });

    it.each(Object.entries(all))("%s, the waiting version already runs: idle", (_from, current) => {
      expect(decide({ current, runningVersion: "8.4" })).toBeNull();
    });

    it.each(Object.entries({ idle, quiet, countdown, ready }))("%s, a cup is on: blocked, and the countdown is off", (_from, current) => {
      expect(decide({ current, blackout: true })).toEqual(decided("blocked", { since: NOW }));
    });

    it("blocked, the cup goes on: nothing changes, even for an emergency or an empty server", () => {
      expect(decide({ current: blocked, blackout: true })).toEqual(blocked);
      expect(decide({ current: blocked, blackout: true, activeHumans: 0 })).toEqual(blocked);
      expect(decide({ current: blocked, blackout: true, ...urgent })).toEqual(blocked);
    });

    it.each(Object.entries({ idle, quiet, blocked }))("%s, nobody plays: ready at once", (_from, current) => {
      expect(decide({ current, activeHumans: 0 })).toEqual(decided("ready", { since: NOW }));
    });

    it.each(Object.entries({ idle, blocked }))("%s, people play: quiet", (_from, current) => {
      expect(decide({ current })).toEqual(decided("quiet", { since: NOW }));
    });

    it("quiet, people play on: nothing changes until the night", () => {
      expect(decide({ current: quiet, now: NIGHT - 1 })).toEqual(quiet);
    });

    it("quiet, the night comes: countdown of ten minutes", () => {
      expect(decide({ current: quiet, now: NIGHT })).toEqual(decided("countdown", { deadline: NIGHT + 10 * MIN, since: NIGHT }));
    });

    it.each(Object.entries({ idle, quiet, blocked }))("%s, an emergency: countdown of two minutes", (_from, current) => {
      expect(decide({ current, ...urgent })).toEqual(decided("countdown", { deadline: NOW + 2 * MIN, since: NOW }));
    });

    it("an emergency on an empty server: ready at once", () => {
      expect(decide({ ...urgent, activeHumans: 0 })).toEqual(decided("ready", { since: NOW }));
    });

    it("countdown goes on until its deadline, and the deadline does not move", () => {
      expect(decide({ current: countdown, now: NOW + 5 * MIN - 1 })).toEqual(countdown);
    });

    it("countdown, the last person leaves: ready before the deadline", () => {
      expect(decide({ current: countdown, activeHumans: 0 })).toEqual(decided("ready", { deadline: NOW + 5 * MIN, since: NOW }));
    });

    it("countdown, the deadline comes: ready", () => {
      const now = NOW + 5 * MIN;
      expect(decide({ current: countdown, now })).toEqual(decided("ready", { deadline: now, since: now }));
    });

    it("ready stays ready, whoever plays", () => {
      expect(decide({ current: ready })).toEqual(ready);
      expect(decide({ current: ready, activeHumans: 0 })).toEqual(ready);
    });
  });

  describe("an updater that does not come", () => {
    const since = NOW - update.READY_STALL_MS;

    it("ready for 90 s: stalled, not a moment sooner", () => {
      const current = decided("ready", { since });
      expect(decide({ current, now: NOW - 1 })).toEqual(current);
      expect(decide({ current })).toEqual(decided("stalled", { since: NOW }));
    });

    it("counts only the time this process has been alive", () => {
      const current = decided("ready", { since: NOW - 60 * MIN });
      expect(decide({ current, aliveSince: since + 1 })).toEqual(current);
      expect(decide({ current, aliveSince: since })?.phase).toBe("stalled");
    });

    it("stalled stays stalled: an empty server, the night, a cup or an emergency do not bring it back", () => {
      const current = decided("stalled");
      expect(decide({ current, activeHumans: 0 })).toEqual(current);
      expect(decide({ current, now: NIGHT })).toEqual(current);
      expect(decide({ current, blackout: true })).toEqual(current);
      expect(decide({ current, ...urgent })).toEqual(current);
    });

    it("a new release starts over", () => {
      expect(decide({ current: decided("stalled", { forced: true }), pending: successor })).toEqual(
        decided("quiet", { pendingId: "p2", version: "8.5", since: NOW })
      );
    });

    it("an admin's force starts over", () => {
      expect(decide({ current: decided("stalled"), force: true })).toEqual(
        decided("countdown", { deadline: NOW + 2 * MIN, since: NOW, forced: true })
      );
      expect(decide({ current: decided("stalled"), force: true, activeHumans: 0 })?.phase).toBe("ready");
    });
  });

  describe("a newer release takes the place of the waiting one", () => {
    it("during the countdown: the deadline and the force stay", () => {
      const current = decided("countdown", { deadline: NOW + 5 * MIN, forced: true });
      expect(decide({ current, pending: successor })).toEqual({ ...current, pendingId: "p2", version: "8.5" });
      expect(decide({ current, pending: { ...successor, emergency: true } })?.deadline).toBe(NOW + 5 * MIN);
    });

    it("in ready: still ready, and the updater has its 90 s again", () => {
      const current = decided("ready", { deadline: NOW - 80_000, since: NOW - 80_000 });
      expect(decide({ current, pending: successor })).toEqual({ ...current, pendingId: "p2", version: "8.5", since: NOW });
    });

    it("in the quiet wait: the night is still the first one after the first of them", () => {
      const late = { ...successor, builtAt: NIGHT - 1 };
      expect(decide({ current: decided("quiet"), pending: late, now: NIGHT })?.phase).toBe("countdown");
    });
  });

  describe("an admin's force", () => {
    const forcedCountdown = decided("countdown", { deadline: NOW + 2 * MIN, since: NOW, forced: true });

    it("passes a running cup, and goes on passing it", () => {
      expect(decide({ current: decided("blocked"), blackout: true, force: true })).toEqual(forcedCountdown);
      expect(decide({ current: forcedCountdown, blackout: true, now: NOW + 1 })).toEqual(forcedCountdown);
      expect(decide({ current: decided("ready", { forced: true }), blackout: true })?.phase).toBe("ready");
    });

    it("with nobody playing: ready at once", () => {
      expect(decide({ blackout: true, force: true, activeHumans: 0 })).toEqual(decided("ready", { since: NOW, forced: true }));
    });

    it("shortens a long countdown to two minutes and never makes a short one longer", () => {
      const running = (left: number): Decision => decided("countdown", { deadline: NOW + left });
      expect(decide({ current: running(9 * MIN), force: true })).toEqual({ ...running(2 * MIN), forced: true });
      expect(decide({ current: running(MIN), force: true })).toEqual({ ...running(MIN), forced: true });
    });
  });

  describe("a crash", () => {
    it("in the middle of the countdown: the new process goes on to the same deadline", () => {
      const current = decided("countdown", { deadline: NOW + 5 * MIN });
      expect(decide({ current, aliveSince: NOW })).toEqual(current);
    });

    it("a countdown read without its deadline gets a whole one", () => {
      expect(decide({ current: decided("countdown") })?.deadline).toBe(NOW + 10 * MIN);
    });
  });
});

describe("nightAfter", () => {
  const riga = (from: string): string => new Date(nightAfter(Date.parse(from), 4, "Europe/Riga")).toISOString();

  it.each([
    ["the evening before", "2026-12-21T18:00:00Z", "2026-12-22T02:00:00.000Z"],
    ["a moment before", "2026-12-22T01:59:59Z", "2026-12-22T02:00:00.000Z"],
    ["at the hour itself, the next one", "2026-12-22T02:00:00Z", "2026-12-23T02:00:00.000Z"],
    ["over the end of the year", "2026-12-31T03:00:00Z", "2027-01-01T02:00:00.000Z"],
    // 2027-03-28 at 03:00 the clock goes to 04:00: 04:00 is one hour nearer.
    ["into the night summer time starts", "2027-03-27T12:00:00Z", "2027-03-28T01:00:00.000Z"],
    ["the night after summer time started", "2027-03-28T01:00:00Z", "2027-03-29T01:00:00.000Z"],
    // 2027-10-31 at 04:00 the clock goes back to 03:00: 04:00 is shown once, an hour later.
    ["into the night summer time ends", "2027-10-30T12:00:00Z", "2027-10-31T02:00:00.000Z"],
    ["the hour that happens twice", "2027-10-31T00:30:00Z", "2027-10-31T02:00:00.000Z"]
  ])("%s", (_name, from, expected) => {
    expect(riga(from)).toBe(expected);
  });
});
