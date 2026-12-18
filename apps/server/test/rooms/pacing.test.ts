import { describe, expect, it } from "vitest";

import { pacingDelayAfter } from "../../src/rooms/pacing.js";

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
