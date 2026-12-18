import { describe, expect, it } from "vitest";

import { cupSwitch } from "../../lib/cup/cupSwitch";

describe("cupSwitch: whether this build of the client has the Weekly Cup", () => {
  it("is on only for the word the server's own switch takes", () => {
    expect(cupSwitch("on")).toBe(true);
    expect(cupSwitch(" ON ")).toBe(true);
  });

  it("is off when nothing is said, and for every other word", () => {
    for (const value of [undefined, "", "off", "1", "true", "yes", "onn"]) {
      expect(cupSwitch(value), String(value)).toBe(false);
    }
  });
});
