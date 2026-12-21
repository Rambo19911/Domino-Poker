import { describe, expect, it } from "vitest";

import { buildSwitch } from "../lib/buildSwitch";

describe("buildSwitch: whether a part the client is built with is on", () => {
  it("is on only for the word the server's own switches take", () => {
    expect(buildSwitch("on")).toBe(true);
    expect(buildSwitch(" ON ")).toBe(true);
  });

  it("is off when nothing is said, and for every other word", () => {
    for (const value of [undefined, "", "off", "1", "true", "yes", "onn"]) {
      expect(buildSwitch(value), String(value)).toBe(false);
    }
  });
});
