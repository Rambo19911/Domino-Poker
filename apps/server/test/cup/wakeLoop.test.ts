import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startWakeLoop } from "../../src/cup/wakeLoop.js";

describe("the cup's wake loop", () => {
  let errors: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    errors = [];
    vi.spyOn(console, "error").mockImplementation((...parts: unknown[]) => {
      errors.push(parts.map(String).join(" "));
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("wakes at once and then at every interval, until it is stopped", async () => {
    let wakes = 0;
    const loop = startWakeLoop(async () => {
      wakes += 1;
    }, 1_000, "cup");
    expect(wakes).toBe(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(wakes).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(wakes).toBe(2);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(wakes).toBe(5);

    await loop.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(wakes).toBe(5);
  });

  it("does not start a wake while the one before is still running", async () => {
    let started = 0;
    let finish: () => void = () => undefined;
    const loop = startWakeLoop(() => {
      started += 1;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    }, 1_000, "cup");

    await vi.advanceTimersByTimeAsync(5_000);
    expect(started).toBe(1);

    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(started).toBe(2);
    finish();
    await loop.stop();
  });

  it("stopping waits for the wake that is running, so its connections can be closed after it", async () => {
    let finish: () => void = () => undefined;
    let finished = false;
    const loop = startWakeLoop(
      () =>
        new Promise<void>((resolve) => {
          finish = () => {
            finished = true;
            resolve();
          };
        }),
      1_000,
      "cup"
    );
    let stopped = false;
    const stopping = loop.stop().then(() => {
      stopped = true;
    });

    await vi.advanceTimersByTimeAsync(5_000);
    expect(stopped).toBe(false);

    finish();
    await stopping;
    expect(finished).toBe(true);
    expect(stopped).toBe(true);
  });

  it("a kick wakes at once, between two turns of the clock", async () => {
    let wakes = 0;
    const loop = startWakeLoop(async () => {
      wakes += 1;
    }, 1_000, "cup");
    await vi.advanceTimersByTimeAsync(300);
    expect(wakes).toBe(1);

    loop.kick();
    expect(wakes).toBe(2);

    // The clock's own turns come when they would have.
    await vi.advanceTimersByTimeAsync(699);
    expect(wakes).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(wakes).toBe(3);
    await loop.stop();
  });

  it("kicks during a wake are followed by one more wake when it ends: it may have looked before what the kick was about", async () => {
    let started = 0;
    let finish: () => void = () => undefined;
    const loop = startWakeLoop(() => {
      started += 1;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    }, 1_000, "cup");

    loop.kick();
    loop.kick();
    loop.kick();
    expect(started).toBe(1);

    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toBe(2);
    // The kicks are spent: the wake that followed them is not followed by another.
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toBe(2);
    await loop.stop();
  });

  it("a kick during a wake that fails is still followed by a wake", async () => {
    let started = 0;
    let fail: (error: Error) => void = () => undefined;
    const loop = startWakeLoop(() => {
      started += 1;
      return started === 1
        ? new Promise<void>((_resolve, reject) => {
            fail = reject;
          })
        : Promise.resolve();
    }, 1_000, "cup");

    loop.kick();
    fail(new RangeError("SECRET"));
    await vi.advanceTimersByTimeAsync(0);

    expect(started).toBe(2);
    expect(errors).toEqual(["[cup] wake failed: RangeError"]);
    await loop.stop();
  });

  it("no wake starts once it is stopped: not for a kick, and not for one that came during the last wake", async () => {
    let started = 0;
    let finish: () => void = () => undefined;
    const loop = startWakeLoop(() => {
      started += 1;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    }, 1_000, "cup");

    loop.kick();
    const stopping = loop.stop();
    finish();
    await stopping;
    loop.kick();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(started).toBe(1);
  });

  it("goes on after a wake that failed, and says only what kind of failure it was", async () => {
    let wakes = 0;
    const loop = startWakeLoop(async () => {
      wakes += 1;
      if (wakes === 1) {
        // What PostgreSQL attaches to a failed write: the row, which for a cup holds the seed.
        throw Object.assign(new Error("new row violates check constraint with SECRET-IN-MESSAGE"), {
          code: "23514",
          detail: "Failing row contains (cup-2026-W51, SECRET-IN-DETAIL)."
        });
      }
    }, 1_000, "cup");

    await vi.advanceTimersByTimeAsync(1_000);

    expect(wakes).toBe(2);
    expect(errors).toEqual(["[cup] wake failed: Error 23514"]);
    await loop.stop();
  });

  it("names a failure that has no code by its kind alone", async () => {
    const loop = startWakeLoop(async () => {
      throw new TypeError("SECRET");
    }, 1_000, "cup");
    await loop.stop();

    expect(errors).toEqual(["[cup] wake failed: TypeError"]);
  });

  it("says whose loop it is, and names a thrown value that is not an error without printing it", async () => {
    const loop = startWakeLoop(() => Promise.reject("SECRET"), 1_000, "social");
    await loop.stop();

    expect(errors).toEqual(["[social] wake failed: unknown"]);
  });
});
