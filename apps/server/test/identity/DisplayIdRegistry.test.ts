import { describe, expect, it } from "vitest";

import {
  DISPLAY_ID_PATTERN,
  DisplayIdRegistry
} from "../../src/identity/DisplayIdRegistry.js";

describe("DisplayIdRegistry", () => {
  it("assigns ids in the #????? (5-digit) format", () => {
    const registry = new DisplayIdRegistry();
    const displayId = registry.assign("player-1");
    expect(displayId).toMatch(/^#\d{5}$/);
  });

  it("is stable within a session (same playerId → same displayId)", () => {
    const registry = new DisplayIdRegistry();
    const first = registry.assign("player-1");
    const second = registry.assign("player-1");
    expect(second).toBe(first);
    expect(registry.size()).toBe(1);
  });

  it("derives deterministically (same playerId → same id in a fresh registry)", () => {
    const a = new DisplayIdRegistry().assign("player-42");
    const b = new DisplayIdRegistry().assign("player-42");
    expect(a).toBe(b);
  });

  it("uses the same format for bot players", () => {
    const registry = new DisplayIdRegistry();
    const botId = registry.assign("bot-seat-3");
    expect(botId).toMatch(DISPLAY_ID_PATTERN);
  });

  it("keeps every assigned id unique, regenerating on collisions", () => {
    const registry = new DisplayIdRegistry();
    const assigned = new Set<string>();

    // Daudz spēlētāju → birthday-paradox sadursmes izpilda pārģenerēšanas ceļu.
    for (let index = 0; index < 1_000; index += 1) {
      const displayId = registry.assign(`player-${index}`);
      expect(displayId, "a short one, for there are plenty").toMatch(/^#\d{5}$/);
      expect(assigned.has(displayId)).toBe(false);
      assigned.add(displayId);
    }
    expect(registry.size()).toBe(1_000);
  });

  it("frees an id on release so it can be reused", () => {
    const registry = new DisplayIdRegistry();
    const original = registry.assign("player-1");
    registry.release("player-1");
    expect(registry.has("player-1")).toBe(false);
    expect(registry.size()).toBe(0);

    // Pēc atbrīvošanas tas pats playerId atkal saņem to pašu deterministisko id.
    const reassigned = registry.assign("player-1");
    expect(reassigned).toBe(original);
  });

  it("holds the number it is told, which nobody else is given, also after a bot that had it is gone", () => {
    const registry = new DisplayIdRegistry();
    const number = registry.assign("bot");
    const former = registry.assign("guest");
    registry.tell("guest", number);
    expect(registry.assign("guest")).toBe(number);
    registry.release("bot");
    expect(registry.assign("bot")).not.toBe(number);
    expect(registry.size()).toBe(2);
    registry.release("guest");
    expect(registry.assign("guest")).toBe(former);
  });

  it("gives a longer number when all the short ones are taken, to each their own", () => {
    const registry = new DisplayIdRegistry();
    for (let nth = 0; nth < 100_000; nth += 1) registry.tell(`player-${nth}`, `#${String(nth).padStart(5, "0")}`);
    const given = Array.from({ length: 1_000 }, (_unused, nth) => registry.assign(`later-${nth}`));
    expect(given.filter((displayId) => !/^#\d{6}$/.test(displayId))).toEqual([]);
    expect(new Set(given).size).toBe(1_000);
    expect(new Set(given.map((displayId) => displayId[1])).size, "every first digit there is").toBe(10);
  });

  it("reports get/has correctly", () => {
    const registry = new DisplayIdRegistry();
    expect(registry.get("player-1")).toBeUndefined();
    expect(registry.has("player-1")).toBe(false);

    const displayId = registry.assign("player-1");
    expect(registry.get("player-1")).toBe(displayId);
    expect(registry.has("player-1")).toBe(true);
  });

  it("rejects an empty playerId", () => {
    const registry = new DisplayIdRegistry();
    expect(() => registry.assign("   ")).toThrow("non-empty playerId");
  });
});
