import { LIGHTNING_SHOWN_MS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { nextStepDelay, pacingDelayAfter } from "../../src/rooms/pacing.js";

const pace = { botPaceMs: 800, trickPauseMs: 1700 };

describe("pacingDelayAfter: how long the table rests after a step", () => {
  it("a bot thinks for a short while after its turn opens", () => {
    expect(pacingDelayAfter({ status: "bot-turn-started", trickComplete: false }, pace)).toBe(320);
  });

  it("a full pace follows a bot's move", () => {
    expect(pacingDelayAfter({ status: "bot-acted", trickComplete: false }, pace)).toBe(800);
  });

  it("a full pace follows the deal of a new round", () => {
    expect(pacingDelayAfter({ status: "round-advanced", trickComplete: false }, pace)).toBe(800);
  });

  it("a finished trick is shown for the trick pause, whatever step finished it", () => {
    expect(pacingDelayAfter({ status: "bot-acted", trickComplete: true }, pace)).toBe(1700);
    expect(pacingDelayAfter({ status: "bot-turn-started", trickComplete: true }, pace)).toBe(1700);
  });

  it("the thinking time is two fifths of the pace, rounded to a whole millisecond", () => {
    expect(pacingDelayAfter({ status: "bot-turn-started", trickComplete: false }, { botPaceMs: 1, trickPauseMs: 0 })).toBe(0);
    expect(pacingDelayAfter({ status: "bot-turn-started", trickComplete: false }, { botPaceMs: 4, trickPauseMs: 0 })).toBe(2);
  });
});

describe("nextStepDelay: a tile that Lightning turned up is shown before the server moves", () => {
  const NOW = 50_000;
  const turnEndsIn = (ms: number) => ({ deadlineAt: NOW + ms });

  it("waits from the strike on, while a turn is open", () => {
    expect(nextStepDelay(320, { turn: turnEndsIn(9_000), struckAt: NOW }, NOW)).toBe(LIGHTNING_SHOWN_MS);
    expect(nextStepDelay(320, { turn: turnEndsIn(9_000), struckAt: NOW - 800 }, NOW)).toBe(LIGHTNING_SHOWN_MS - 800);
  });

  it("does not hold back a turn that is still to open: it may be a person's", () => {
    expect(nextStepDelay(800, { turn: undefined, struckAt: NOW }, NOW)).toBe(800);
  });

  it("changes nothing without a strike, or long after one", () => {
    expect(nextStepDelay(320, { turn: turnEndsIn(9_000), struckAt: undefined }, NOW)).toBe(320);
    expect(nextStepDelay(320, { turn: turnEndsIn(9_000), struckAt: NOW - LIGHTNING_SHOWN_MS }, NOW)).toBe(320);
  });

  it("does not wait past the turn's clock, and never makes the usual pause shorter", () => {
    expect(nextStepDelay(320, { turn: turnEndsIn(1_000), struckAt: NOW }, NOW)).toBe(1_000);
    expect(nextStepDelay(320, { turn: turnEndsIn(100), struckAt: NOW }, NOW)).toBe(320);
  });

  it("is 0 with a tempo of 0", () => {
    expect(nextStepDelay(0, { turn: turnEndsIn(9_000), struckAt: NOW }, NOW)).toBe(0);
  });
});
