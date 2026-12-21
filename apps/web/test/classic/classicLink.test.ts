import { describe, expect, it } from "vitest";

import { readClassicLink } from "../../lib/classic/classicLink";

describe("the address of Classic Domino", () => {
  it("opens a match against bots, with a seed when the address gives one", () => {
    expect(readClassicLink("#classic", true)).toEqual({ kind: "bots", seed: null });
    expect(readClassicLink("#classic=abc%20d", true)).toEqual({ kind: "bots", seed: "abc d" });
  });

  it("opens the open rooms' lobby", () => {
    expect(readClassicLink("#classic-rooms", true)).toEqual({ kind: "rooms" });
  });

  it("means nothing without the switch, or for another address", () => {
    expect(readClassicLink("#classic-rooms", false)).toBeNull();
    expect(readClassicLink("#classic", false)).toBeNull();
    expect(readClassicLink("#classic=", true)).toBeNull();
    expect(readClassicLink("#classic=%E0%A4%A", true)).toBeNull();
    expect(readClassicLink("#classic-roomsx", true)).toBeNull();
    expect(readClassicLink("#cup", true)).toBeNull();
  });
});
