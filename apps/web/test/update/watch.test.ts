import { describe, expect, it } from "vitest";

import { announcedMinutes, IDLE_WATCH, msToChange, nextAskDelay, reduceWatch, stageAt, WATCH, type Watch, type WatchEvent } from "../../lib/update/watch";

const MIN = 60_000;
/** The server's clock is an hour ahead of this device's. */
const AHEAD = 3_600_000;
const T = 1_000_000;

const run = (...events: WatchEvent[]): Watch => events.reduce(reduceWatch, IDLE_WATCH);
const answer = (at: number, version = "8.4", notice: { phase: "countdown" | "ready"; left: number } | null = null, askedAt = at): WatchEvent => ({
  type: "answer",
  askedAt,
  at,
  status: {
    version,
    serverNow: at + AHEAD,
    notice: notice === null ? null : { phase: notice.phase, version: "8.5", deadline: at + AHEAD + notice.left }
  }
});
const counting = answer(T, "8.4", { phase: "countdown", left: 10 * MIN });
const ready = answer(T, "8.4", { phase: "ready", left: 0 });

describe("stageAt", () => {
  it("says nothing while nothing waits and before the first answer", () => {
    expect(stageAt(IDLE_WATCH, T)).toEqual({ kind: "none" });
    expect(stageAt(run(answer(T)), T)).toEqual({ kind: "none" });
  });

  it("counts by the server's clock, whatever this device's clock says", () => {
    expect(stageAt(run(counting), T + 1 * MIN)).toEqual({ kind: "countdown", version: "8.5", deadline: T + 10 * MIN });
  });

  it("keeps counting while the server is silent before the deadline", () => {
    expect(stageAt(run(counting), T + 2 * MIN).kind).toBe("countdown");
  });

  it("is updating from the deadline on, when ready, and when the socket closed for a restart", () => {
    expect(stageAt(run(counting), T + 10 * MIN - 1).kind).toBe("countdown");
    expect(stageAt(run(counting), T + 10 * MIN).kind).toBe("updating");
    expect(stageAt(run(ready), T).kind).toBe("updating");
    expect(stageAt(run(answer(T), { type: "restart", at: T }), T).kind).toBe("updating");
  });

  it("stays updating while the server is down after it said ready, but not forever", () => {
    const down = run(ready);
    expect(stageAt(down, T + 60_000).kind).toBe("updating");
    expect(stageAt(down, T + WATCH.giveUpMs).kind).toBe("none");
  });

  it("tells the new version for a while once the server is back with it", () => {
    const back = run(ready, { type: "restart", at: T }, answer(T + 9_000, "8.5"));
    expect(stageAt(back, T + 9_000)).toEqual({ kind: "updated", version: "8.5" });
    expect(stageAt(back, T + 9_000 + WATCH.updatedMs - 1).kind).toBe("updated");
    expect(stageAt(back, T + 9_000 + WATCH.updatedMs)).toEqual({ kind: "none" });
  });

  it("tells of no update when the same version, or an older one, comes back", () => {
    expect(stageAt(run(ready, { type: "restart", at: T }, answer(T + 9_000, "8.4")), T + 9_000)).toEqual({ kind: "none" });
    expect(stageAt(run(answer(T, "8.10"), answer(T + 1, "8.9")), T + 1)).toEqual({ kind: "none" });
  });

  it("keeps telling the new version when the server says it again", () => {
    const back = run(answer(T, "8.4"), answer(T + 1_000, "8.5"), answer(T + 2_000, "8.5"));
    expect(stageAt(back, T + 2_000)).toEqual({ kind: "updated", version: "8.5" });
  });

  it("stays updating when the old server still answers ready after it closed the socket", () => {
    expect(stageAt(run({ type: "restart", at: T }, ready), T).kind).toBe("updating");
  });

  it("stays updating when an answer asked for before the restart comes after it", () => {
    const late = run({ type: "restart", at: T }, answer(T + 50, "8.4", null, T - 50));
    expect(stageAt(late, T + 50).kind).toBe("updating");
    expect(stageAt(reduceWatch(late, answer(T + 3_000, "8.5")), T + 3_000)).toEqual({ kind: "updated", version: "8.5" });
  });

  it("counts the updating from its first word, however often it is told of it", () => {
    for (const again of [answer(MIN, "8.4", { phase: "ready", left: 0 }), { type: "restart", at: MIN } as const]) {
      const watch = run(answer(0, "8.4", { phase: "ready", left: 0 }), again);
      expect(stageAt(watch, WATCH.giveUpMs - 1).kind).toBe("updating");
      expect(stageAt(watch, WATCH.giveUpMs).kind).toBe("none");
    }
  });

  it("ends the countdown when the notice is taken back", () => {
    expect(stageAt(run(counting, answer(T + MIN)), T + MIN)).toEqual({ kind: "none" });
  });

  it("forgets everything when the server turns out not to know of updates", () => {
    expect(run(counting, { type: "absent" })).toEqual(IDLE_WATCH);
  });

  it("tells a version the page was reloaded for", () => {
    expect(stageAt(run({ type: "told", at: T, version: "8.5" }), T)).toEqual({ kind: "updated", version: "8.5" });
  });
});

describe("msToChange", () => {
  it("is the time to the next change of the stage", () => {
    expect(msToChange(IDLE_WATCH, T)).toBeNull();
    expect(msToChange(run(counting), T + MIN)).toBe(9 * MIN);
    expect(msToChange(run(ready), T + 1_000)).toBe(WATCH.giveUpMs - 1_000);
    expect(msToChange(run({ type: "told", at: T, version: "8.5" }), T + 1_000)).toBe(WATCH.updatedMs - 1_000);
  });
});

describe("at the very instant of a change", () => {
  it("waits for the change after it, not for the one that is there", () => {
    expect(msToChange(run(counting), T + 10 * MIN)).toBe(WATCH.giveUpMs);
  });

  it("asks as soon after a deadline just past as after one just reached", () => {
    const stage = { kind: "countdown", version: "8.5", deadline: T } as const;
    expect(nextAskDelay({ visible: true, stage, now: T + 40 })).toBe(WATCH.afterDeadlineMs);
  });
});

describe("nextAskDelay", () => {
  it("asks nothing while the page is hidden", () => {
    expect(nextAskDelay({ visible: false, stage: { kind: "updating" }, now: T })).toBeNull();
  });

  it("asks every half minute, and every three seconds during the update", () => {
    expect(nextAskDelay({ visible: true, stage: { kind: "none" }, now: T })).toBe(30_000);
    expect(nextAskDelay({ visible: true, stage: { kind: "updated", version: "8.5" }, now: T })).toBe(30_000);
    expect(nextAskDelay({ visible: true, stage: { kind: "updating" }, now: T })).toBe(3_000);
  });

  it("asks just after the deadline when that comes first", () => {
    const stage = { kind: "countdown", version: "8.5", deadline: T + 20_000 } as const;
    expect(nextAskDelay({ visible: true, stage, now: T })).toBe(20_300);
    expect(nextAskDelay({ visible: true, stage: { ...stage, deadline: T + 5 * MIN }, now: T })).toBe(30_000);
  });
});

describe("announcedMinutes", () => {
  it("tells the time left as the countdown appears, then at 10, 5 and 1 minutes", () => {
    expect(announcedMinutes(12 * MIN, 12 * MIN)).toBe(12);
    expect(announcedMinutes(12 * MIN, 10 * MIN + 1)).toBe(12);
    expect(announcedMinutes(12 * MIN, 10 * MIN)).toBe(10);
    expect(announcedMinutes(12 * MIN, 6 * MIN)).toBe(10);
    expect(announcedMinutes(12 * MIN, 5 * MIN)).toBe(5);
    expect(announcedMinutes(12 * MIN, 61_000)).toBe(5);
    expect(announcedMinutes(12 * MIN, MIN)).toBe(1);
    expect(announcedMinutes(12 * MIN, 0)).toBe(1);
  });

  it("rounds a begun minute up and tells no mark that was already past", () => {
    expect(announcedMinutes(9 * MIN + 58_000, 9 * MIN + 58_000)).toBe(10);
    expect(announcedMinutes(9 * MIN + 58_000, 7 * MIN)).toBe(10);
    expect(announcedMinutes(2 * MIN, 90_000)).toBe(2);
    expect(announcedMinutes(2 * MIN, 59_000)).toBe(1);
  });
});
