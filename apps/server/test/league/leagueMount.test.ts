import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountLeague, serverClock } from "../../src/league/mountLeague.js";
import { FakeClock } from "../cup/fakeClock.js";
import { PACE } from "./tableWorld.js";

it("on SQLite there is no league, and nothing waits for midnight", () => {
  const clock = new FakeClock();
  const createScheduler = vi.fn(clock.createScheduler);
  expect(mountLeague({ databaseUrl: "./data/dev.sqlite", clock: clock.now, createScheduler, pace: PACE, botsWait: () => undefined })).toBeUndefined();
  expect(createScheduler).not.toHaveBeenCalled();
});

describe("the clock of the server", () => {
  const WEEK_MS = 7 * 86_400_000;
  const NOW = 1_800_000_000_000;
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  it("is moved for looking at whole weeks, and goes on from there", () => {
    const clock = serverClock("development", String(WEEK_MS));
    expect(clock()).toBe(NOW + WEEK_MS);
    vi.advanceTimersByTime(10);
    expect(clock()).toBe(NOW + WEEK_MS + 10);
    expect(serverClock("test", "-5")()).toBe(NOW + 5);
  });

  it("is the time of day when nobody moves it", () => {
    expect([serverClock("development", undefined)(), serverClock("development", "")()]).toEqual([NOW, NOW]);
  });

  it("is never moved in production, whatever the environment says", () => {
    expect([serverClock("production", String(WEEK_MS))(), serverClock("production", "a week")()]).toEqual([NOW, NOW]);
  });

  it("is no guess when the number can not be read", () => {
    expect(() => serverClock("development", "7d")).toThrow("TEST_CLOCK_OFFSET_MS");
  });
});
