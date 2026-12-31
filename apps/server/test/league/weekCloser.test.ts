import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Closing, LeagueDay } from "../../src/league/LeagueStore.js";
import { WeekCloser } from "../../src/league/WeekCloser.js";

const MINUTE = 60_000;
const [NOTHING, CLOSED]: readonly Closing[] = [{ status: "nothing" }, { status: "closed", week: "20270111" }];

/** A server whose database answers what the test has laid ready, and `nothing` after it. */
class Server {
  now = 1_000;
  isOn = true;
  /** Everything that was asked of the store and told, in its order. */
  readonly did: string[] = [];
  readonly closings: Closing[] = [];
  readonly prizes: string[][] = [];
  /** Runs before each call: what it throws or waits for, the call throws or waits for. */
  before: (call: string) => Promise<void> | void = () => undefined;
  readonly closer = new WeekCloser({
    store: {
      markOff: (from, to) => this.call(`off ${from}-${to}`, () => undefined),
      closeWeek: () => this.call("close", () => this.closings.shift() ?? NOTHING!),
      payPrizes: () => this.call("pay", () => this.prizes.shift() ?? [])
    },
    standIn: ({ groupId, day }: Pick<LeagueDay, "groupId" | "day">) => this.call(`play ${groupId} ${day}`, () => undefined),
    isOn: () => this.isOn,
    prizeCame: (userId) => this.did.push(`tell ${userId}`),
    clock: () => this.now
  });

  /** What was done since it was last asked. */
  took(): string[] {
    return this.did.splice(0);
  }

  private async call<T>(name: string, answer: () => T): Promise<T> {
    this.did.push(name);
    await this.before(name);
    return answer();
  }
}

describe("what closes the weeks", () => {
  let server: Server;
  let errors: string[];
  beforeEach(() => {
    vi.useFakeTimers();
    errors = [];
    vi.spyOn(console, "error").mockImplementation((line: string) => void errors.push(line));
    server = new Server();
  });
  afterEach(async () => {
    await server.closer.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it("closes one week after another, has the missing days played, and pays until nobody is left", async () => {
    server.closings.push(CLOSED!, { status: "waits", days: [{ groupId: "a", day: "1" }, { groupId: "b", day: "2" }] }, CLOSED!);
    server.prizes.push(["ann", "bob"], ["cid"]);
    server.closer.start();
    await settle();
    expect(server.took()).toEqual(["close", "close", "play a 1", "play b 2", "close", "close", "pay", "tell ann", "tell bob", "pay", "tell cid", "pay"]);
  });

  it("looks for unpaid prizes at the start, on a new day and after a closing, not every minute", async () => {
    server.closer.start();
    await settle();
    expect(server.took()).toEqual(["close", "pay"]);
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(server.took()).toEqual(["close", "close"]);
    server.closer.dayBegan();
    await settle();
    expect(server.took()).toEqual(["close", "pay"]);
    server.closings.push(CLOSED!);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(server.took()).toEqual(["close", "close", "pay"]);
  });

  it("looks once more when a day begins while it is paying", async () => {
    let go = (): void => undefined;
    server.before = (call) => (call === "pay" ? new Promise<void>((resolve) => (go = resolve)) : undefined);
    server.closer.start();
    await settle();
    server.closer.dayBegan();
    server.before = () => undefined;
    go();
    await settle();
    expect(server.took()).toEqual(["close", "pay", "close", "pay"]);
  });

  it("goes on a minute later when the database was away, at the closing or in the middle of the prizes", async () => {
    for (const lost of ["close", "pay"]) {
      let isAway = true;
      server.before = (call) => {
        if (call === lost && isAway) throw Object.assign(new Error("a row of ann"), { code: "57P01" });
      };
      if (lost === "close") server.closer.start();
      else server.closer.dayBegan();
      await settle();
      expect(server.took().at(-1)).toBe(lost);
      expect(errors.splice(0)).toEqual(["[league] wake failed: Error 57P01"]);
      isAway = false;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(server.took()).toEqual(["close", "pay"]);
    }
  });

  it("writes down that the league is off, before a closing and for the week that this opens", async () => {
    server.isOn = false;
    server.closer.start();
    await settle();
    expect(server.took()).toEqual(["off 1000-1000", "close", "off 1000-1000", "pay"]);
    server.now = 61_000;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(server.took()).toEqual(["off 61000-61000", "close", "off 61000-61000"]);
    server.isOn = true;
    server.closer.switched();
    await settle();
    expect(server.took()).toEqual(["close"]);
  });

  it("does not forget that it was off for a moment while the database was away or a round was under way", async () => {
    server.closer.start();
    await settle();
    server.took();
    server.before = () => Promise.reject(new Error("away"));
    server.isOn = false;
    server.closer.switched();
    server.now = 5_000;
    server.closer.switched();
    server.isOn = true;
    await settle();
    expect(new Set(server.took())).toEqual(new Set(["off 1000-1000", "off 1000-5000"]));

    let go = (): void => undefined;
    server.before = (call) => (call === "close" ? new Promise<void>((resolve) => (go = resolve)) : undefined);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(server.took()).toEqual(["off 1000-5000", "close"]);
    go();
    server.before = () => undefined;
    await settle();
    expect(server.took()).toEqual(["off 1000-5000"]);

    server.before = (call) => (call === "close" ? new Promise<void>((resolve) => (go = resolve)) : undefined);
    await vi.advanceTimersByTimeAsync(MINUTE);
    server.now = 9_000;
    server.isOn = false;
    server.closer.switched();
    server.isOn = true;
    server.before = () => undefined;
    go();
    await settle();
    expect(server.took()).toEqual(["close", "off 9000-9000", "close", "off 9000-9000"]);
  });

  it("stops behind the step under way, whatever is left", async () => {
    for (const step of ["close", "pay"]) {
      server = new Server();
      server.closings.push(CLOSED!, CLOSED!);
      server.prizes.push(["ann"], ["bob"]);
      let go = (): void => undefined;
      server.before = (call) => (call === step ? new Promise<void>((resolve) => (go = resolve)) : undefined);
      server.closer.start();
      await settle();
      const hasStopped = vi.fn();
      const stopping = server.closer.stop().then(hasStopped);
      await settle();
      expect(hasStopped).not.toHaveBeenCalled();
      go();
      await stopping;
      server.closer.dayBegan();
      server.closer.switched();
      await vi.advanceTimersByTimeAsync(3 * MINUTE);
      expect(server.took()).toEqual(step === "close" ? ["close"] : ["close", "close", "close", "pay", "tell ann"]);
    }
  });
});
