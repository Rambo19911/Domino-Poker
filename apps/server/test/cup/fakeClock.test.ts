import { describe, expect, it } from "vitest";

import { FakeClock } from "./fakeClock.js";

describe("FakeClock: the clock the table tests move by hand", () => {
  it("fires each timer at its own instant, earliest first, and stops at the target", () => {
    const clock = new FakeClock(100);
    const seen: string[] = [];
    clock.createScheduler().schedule(130, () => seen.push(`b@${clock.now()}`));
    clock.createScheduler().schedule(110, () => seen.push(`a@${clock.now()}`));
    clock.createScheduler().schedule(151, () => seen.push(`c@${clock.now()}`));

    clock.advance(50);

    expect(seen).toEqual(["a@110", "b@130"]);
    expect(clock.now()).toBe(150);
    expect(clock.pendingTimers()).toBe(1);
  });

  it("fires timers due at the same instant in the order they were set", () => {
    const clock = new FakeClock(0);
    const seen: string[] = [];
    const first = clock.createScheduler();
    const second = clock.createScheduler();
    second.schedule(10, () => seen.push("second"));
    first.schedule(10, () => seen.push("first"));

    clock.advance(10);

    expect(seen).toEqual(["second", "first"]);
  });

  it("fires a timer that was set by a timer, if it is due before the target", () => {
    const clock = new FakeClock(0);
    const seen: number[] = [];
    const timer = clock.createScheduler();
    const tick = (): void => {
      seen.push(clock.now());
      timer.schedule(clock.now() + 4, tick);
    };
    timer.schedule(4, tick);

    clock.advance(10);

    expect(seen).toEqual([4, 8]);
  });

  it("a scheduler holds one timer: setting it again replaces it, cancelling removes it", () => {
    const clock = new FakeClock(0);
    const seen: string[] = [];
    const timer = clock.createScheduler();
    timer.schedule(5, () => seen.push("old"));
    timer.schedule(7, () => seen.push("new"));
    const other = clock.createScheduler();
    other.schedule(6, () => seen.push("cancelled"));
    other.cancel();

    clock.advance(10);

    expect(seen).toEqual(["new"]);
    expect(clock.pendingTimers()).toBe(0);
  });

  it("an overdue timer fires without moving the clock back", () => {
    const clock = new FakeClock(100);
    let at = 0;
    clock.createScheduler().schedule(40, () => {
      at = clock.now();
    });

    clock.advance(0);

    expect(at).toBe(100);
  });

  it("runUntil fires timers until the condition holds and leaves the clock at the last one", () => {
    const clock = new FakeClock(0);
    let count = 0;
    const timer = clock.createScheduler();
    const tick = (): void => {
      count += 1;
      timer.schedule(clock.now() + 3, tick);
    };
    timer.schedule(3, tick);

    clock.runUntil(() => count === 4);

    expect(clock.now()).toBe(12);
    expect(clock.nextFireAt()).toBe(15);
  });

  it("runUntil fails instead of hanging when nothing is pending or the limit is reached", () => {
    const idle = new FakeClock(0);
    expect(() => idle.runUntil(() => false)).toThrow("no timer is pending");

    const busy = new FakeClock(0);
    const timer = busy.createScheduler();
    const tick = (): void => timer.schedule(busy.now() + 1, tick);
    timer.schedule(1, tick);
    expect(() => busy.runUntil(() => false, 25)).toThrow("after 25 timers");
    expect(busy.now()).toBe(25);
  });
});
