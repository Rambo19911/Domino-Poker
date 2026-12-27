import { describe, expect, it } from "vitest";

import { LastSeen } from "../../src/social/LastSeen.js";

const MINUTE = 60_000;

/** A storage that writes down what it is told, and fails while `broken` is on. */
function watched() {
  const written: [userId: string, minute: number][] = [];
  const lines: string[] = [];
  const world = { minute: 0, broken: false };
  const lastSeen = new LastSeen({
    store: {
      seen: async (userId, at) => {
        if (world.broken) throw new Error("the connection of anna is gone");
        written.push([userId, at / MINUTE]);
      }
    },
    clock: () => world.minute * MINUTE,
    log: (line) => lines.push(line)
  });
  return { lastSeen, written, lines, world };
}

describe("LastSeen", () => {
  it("writes each account once in five minutes, however often it comes", () => {
    const { lastSeen, written, world } = watched();
    for (const [minute, userId] of [[0, "anna"], [0, "anna"], [3, "ben"], [4.9, "anna"], [5, "anna"], [7.9, "ben"], [8, "ben"], [9.9, "anna"], [10, "anna"]] as const) {
      world.minute = minute;
      lastSeen.saw(userId);
    }
    expect(written).toEqual([["anna", 0], ["ben", 3], ["anna", 5], ["ben", 8], ["anna", 10]]);
  });

  it("says that a write failed, and not whose; the account is written again five minutes later", async () => {
    const { lastSeen, written, lines, world } = watched();
    world.broken = true;
    lastSeen.saw("anna");
    await Promise.resolve();
    expect(lines).toEqual(["[social] when an account was last here was not kept (Error)"]);

    world.broken = false;
    world.minute = 4;
    lastSeen.saw("anna");
    world.minute = 5;
    lastSeen.saw("anna");
    expect(written).toEqual([["anna", 5]]);
    expect(lines).toHaveLength(1);
  });
});
