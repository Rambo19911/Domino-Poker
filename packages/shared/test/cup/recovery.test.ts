import { describe, expect, it } from "vitest";

import { cup } from "../../src/index.js";

const NOW = Date.parse("2026-12-19T18:20:00Z");
const { gapMs, pauseAfterMs, recoveryLimitMs } = cup.CUP_CONFIG;

describe("outage: how long nobody conducted the cups, as a running cup lives through it", () => {
  it("a conductor that wrote a moment ago: nothing happened", () => {
    expect(cup.outage(NOW, NOW)).toBe("none");
    expect(cup.outage(NOW - pauseAfterMs + 1, NOW)).toBe("none");
  });

  it("from one pause on, the cup is paused", () => {
    expect(cup.outage(NOW - pauseAfterMs, NOW)).toBe("paused");
    expect(cup.outage(NOW - recoveryLimitMs, NOW)).toBe("paused");
  });

  it("past the recovery limit, it was down too long", () => {
    expect(cup.outage(NOW - recoveryLimitMs - 1, NOW)).toBe("too_long");
  });

  it("no conductor ever wrote: nothing to judge", () => {
    expect(cup.outage(undefined, NOW)).toBe("none");
  });

  it("the pause comes long before the limit, and the limit is ten minutes", () => {
    expect(pauseAfterMs).toBe(60_000);
    expect(recoveryLimitMs).toBe(10 * 60_000);
  });
});

describe("tableOpening: how a table of the stage a cup is in is opened by a server", () => {
  const STARTS = NOW + 30_000;

  it("the first time, as drawn: play at the instant of the draw", () => {
    expect(cup.tableOpening({ openedBefore: false, checkpoint: false, stageStartsAt: STARTS, downSince: undefined, now: NOW })).toEqual({
      kind: "start",
      startsAt: STARTS
    });
  });

  it("the first time, but its play should have started already (the server died after the draw): a whole countdown from now", () => {
    expect(cup.tableOpening({ openedBefore: false, checkpoint: false, stageStartsAt: NOW - 1, downSince: NOW - 5_000, now: NOW })).toEqual({
      kind: "start",
      startsAt: NOW + gapMs
    });
    expect(cup.tableOpening({ openedBefore: false, checkpoint: false, stageStartsAt: NOW, downSince: undefined, now: NOW })).toEqual({ kind: "start", startsAt: NOW + gapMs });
    // Not even a server that has hosted nothing yet deals at once a table nobody has seen.
    expect(cup.tableOpening({ openedBefore: false, checkpoint: false, stageStartsAt: NOW - 60_000, downSince: NOW - 30_000, now: NOW })).toEqual({ kind: "start", startsAt: NOW + gapMs });
  });

  it("again, while it was counting down when the server went down: the same countdown while it runs, a whole one from now once it is over", () => {
    expect(cup.tableOpening({ openedBefore: true, checkpoint: false, stageStartsAt: STARTS, downSince: STARTS - 40_000, now: NOW })).toEqual({
      kind: "start",
      startsAt: STARTS
    });
    // The countdown ended while the server was down: nobody saw play begin, so it counts down again.
    expect(cup.tableOpening({ openedBefore: true, checkpoint: false, stageStartsAt: NOW - 10_000, downSince: NOW - 10_001, now: NOW })).toEqual({
      kind: "start",
      startsAt: NOW + gapMs
    });
  });

  it("again, in round 1 when the server went down: round 1 is dealt anew at once, no countdown", () => {
    expect(cup.tableOpening({ openedBefore: true, checkpoint: false, stageStartsAt: NOW - 60_000, downSince: NOW - 60_000, now: NOW })).toEqual({
      kind: "start",
      startsAt: NOW - 60_000
    });
    // Opened again by the server that hosted it: what was due is due.
    expect(cup.tableOpening({ openedBefore: true, checkpoint: false, stageStartsAt: NOW - 1, downSince: undefined, now: NOW })).toEqual({ kind: "start", startsAt: NOW - 1 });
  });

  it("from its checkpoint: the round after the last one saved is dealt anew, whenever its stage started", () => {
    expect(cup.tableOpening({ openedBefore: true, checkpoint: true, stageStartsAt: NOW - 600_000, downSince: NOW - 9_000, now: NOW })).toEqual({ kind: "checkpoint" });
    expect(cup.tableOpening({ openedBefore: true, checkpoint: true, stageStartsAt: NOW - 600_000, downSince: undefined, now: NOW })).toEqual({ kind: "checkpoint" });
  });
});

describe("isStalled: a table that should have moved on and has not", () => {
  it("is stalled once the margin past what it waited for has gone by, and not before", () => {
    expect(cup.STALL_MARGIN_MS).toBe(5_000);
    expect(cup.isStalled({ kind: "move_clock", at: NOW }, NOW + cup.STALL_MARGIN_MS)).toBe(false);
    expect(cup.isStalled({ kind: "move_clock", at: NOW }, NOW + cup.STALL_MARGIN_MS + 1)).toBe(true);
    expect(cup.isStalled({ kind: "start", at: NOW }, NOW - 1)).toBe(false);
  });

  it("the margin is well inside one move clock", () => {
    expect(cup.STALL_MARGIN_MS * 4).toBeLessThan(cup.CUP_CONFIG.moveClockMs);
  });
});
