import { describe, expect, it } from "vitest";

import { LIGHTNING_SHOWN_MS, pauseAfterStrike } from "../src/index.js";

describe("pauseAfterStrike: a bot's pause once Lightning has turned a tile up", () => {
  it("lasts until the tile has been shown", () => {
    expect(pauseAfterStrike(800, 0)).toBe(LIGHTNING_SHOWN_MS);
    expect(pauseAfterStrike(320, 800)).toBe(LIGHTNING_SHOWN_MS - 800);
  });

  it("is the longer of the two, never their sum", () => {
    expect(pauseAfterStrike(LIGHTNING_SHOWN_MS + 1, 0)).toBe(LIGHTNING_SHOWN_MS + 1);
    expect(pauseAfterStrike(800, LIGHTNING_SHOWN_MS - 800)).toBe(800);
    expect(pauseAfterStrike(800, 60_000)).toBe(800);
  });

  it("is the bot's own where nothing was turned up", () => {
    expect(pauseAfterStrike(800, undefined)).toBe(800);
  });

  it("is none where bots do not pause at all", () => {
    expect(pauseAfterStrike(0, 0)).toBe(0);
  });
});
