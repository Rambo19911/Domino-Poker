import { update } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { parseCommand, parseDecision, parsePending, parseResult, parseSwitching } from "../src/shapes.ts";

const pending = { id: "p1", version: "8.4", emergency: false, builtAt: 1, firstPendingAt: 2 };
const decision = { pendingId: "p1", version: "8.4", phase: "ready", deadline: null, forced: false, since: 3 };
const command = { id: "c1", kind: "rollback", at: 4 };
const result = { version: "8.4", outcome: "applied", at: 5, reason: null, commandId: null, previousVersion: "8.3" };
const wrong = [undefined, null, "", "8", "8.4.1", "../8.4", -1, "x", true, {}, [], Number.NaN];

// The updater runs without dependencies, so it checks its files by hand. The shared zod
// schemas are the contract: for every field and every wrong value both must say the same.
describe.each([
  ["pending", pending, parsePending, update.pendingReleaseSchema],
  ["decision", decision, parseDecision, update.updateDecisionSchema],
  ["command", command, parseCommand, update.updateCommandSchema],
  ["result", result, parseResult, update.updateResultSchema]
] as const)("%s.json", (_name, good, parse, schema) => {
  it("is read when it is right", () => {
    expect(parse(good)).toEqual(good);
    expect(schema.safeParse(good).success).toBe(true);
  });

  it.each(Object.keys(good))("agrees with the shared schema about a wrong %s", (field) => {
    for (const value of wrong) {
      const candidate = { ...good, [field]: value };
      expect([field, value, parse(candidate) !== null]).toEqual([field, value, schema.safeParse(candidate).success]);
    }
  });

  it("is nothing when it is not an object", () => {
    for (const value of [null, undefined, "text", 7, []]) {
      expect(parse(value)).toBeNull();
    }
  });
});

describe("switching.json", () => {
  const switching = { id: "p1", from: "8.3", to: "8.4", stage: "back", reason: "why" };
  it("is read when it is right", () => {
    expect(parseSwitching(switching)).toEqual(switching);
    expect(parseSwitching({ ...switching, from: null, reason: null })).toEqual({ ...switching, from: null, reason: null });
  });
  it.each([["id", ""], ["from", "x"], ["to", null], ["stage", "sideways"], ["reason", 4]])("is nothing with a wrong %s", (field, value) => {
    expect(parseSwitching({ ...switching, [field]: value })).toBeNull();
  });
});
