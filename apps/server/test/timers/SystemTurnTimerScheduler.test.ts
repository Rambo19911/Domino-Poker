import { describe, expect, it } from "vitest";

import { SystemTurnTimerScheduler } from "../../src/timers/SystemTurnTimerScheduler.js";

type Handle = ReturnType<typeof setTimeout>;

function makeRecorder(now = 1000) {
  const scheduled: Array<{ readonly delay: number; readonly run: () => void }> = [];
  let cleared = 0;
  let handleSeq = 0;
  const scheduler = new SystemTurnTimerScheduler({
    clock: () => now,
    setTimeoutFn: (run, delay) => {
      scheduled.push({ delay, run });
      handleSeq += 1;
      return handleSeq as unknown as Handle;
    },
    clearTimeoutFn: () => {
      cleared += 1;
    }
  });
  return {
    scheduler,
    scheduled,
    clearedCount: () => cleared,
    /** The system timer armed last goes off when the clock says `at`. */
    fireLastAt: (at: number) => {
      now = at;
      scheduled.at(-1)!.run();
    }
  };
}

describe("SystemTurnTimerScheduler (Phase 7.1)", () => {
  it("computes the delay as fireAt minus the current clock", () => {
    const { scheduler, scheduled } = makeRecorder(1000);
    scheduler.schedule(3500, () => {});
    expect(scheduled[0]?.delay).toBe(2500);
  });

  it("clamps a past fireAt to a zero delay", () => {
    const { scheduler, scheduled } = makeRecorder(1000);
    scheduler.schedule(500, () => {});
    expect(scheduled[0]?.delay).toBe(0);
  });

  it("replaces the previous timer when re-scheduled (one active timer)", () => {
    const { scheduler, scheduled, clearedCount } = makeRecorder(1000);
    scheduler.schedule(2000, () => {});
    scheduler.schedule(3000, () => {});
    expect(clearedCount()).toBe(1);
    expect(scheduled).toHaveLength(2);
  });

  it("cancel clears the pending timer and is idempotent", () => {
    const { scheduler, clearedCount } = makeRecorder(1000);
    scheduler.schedule(2000, () => {});
    scheduler.cancel();
    scheduler.cancel();
    expect(clearedCount()).toBe(1);
  });

  // A system timer measures time by another clock than the one the game reads, so it
  // can go off a millisecond or two before `fireAt`. The engine refuses a timeout whose
  // deadline has not passed, and nothing would ask again: the turn would never end.
  it("waits out the rest when the system timer goes off before fireAt", () => {
    const { scheduler, scheduled, fireLastAt } = makeRecorder(1000);
    const ran: number[] = [];
    scheduler.schedule(3500, () => ran.push(1));

    fireLastAt(3499);
    expect(ran).toEqual([]);
    expect(scheduled).toHaveLength(2);
    expect(scheduled[1]?.delay).toBe(1);

    fireLastAt(3500);
    expect(ran).toEqual([1]);
    expect(scheduled).toHaveLength(2);
  });

  it("a timer that was waiting out the rest is still cancelled", () => {
    const { scheduler, clearedCount, fireLastAt } = makeRecorder(1000);
    scheduler.schedule(3500, () => {});
    fireLastAt(3499);
    scheduler.cancel();
    expect(clearedCount()).toBe(1);
  });

  it("runs once and holds no timer afterwards", () => {
    const { scheduler, clearedCount, fireLastAt } = makeRecorder(1000);
    let ran = 0;
    scheduler.schedule(3500, () => (ran += 1));
    fireLastAt(3501);
    scheduler.cancel();
    expect(ran).toBe(1);
    expect(clearedCount()).toBe(0);
  });
});
