import { describe, expect, it } from "vitest";

import { attemptOf, entryRef, prizeRef } from "../../src/cup/cupLedger.js";

describe("Weekly Cup ledger refs", () => {
  it("a fee and its refund are keyed by cup and attempt", () => {
    expect(entryRef("cup-2026-W51", 1)).toBe("cup-2026-W51:1");
    expect(entryRef("cup-2026-W51", 2)).toBe("cup-2026-W51:2");
  });

  it("the attempt is read back from the key of a fee, and from nothing else", () => {
    expect(attemptOf("cup-2026-W51", entryRef("cup-2026-W51", 1))).toBe(1);
    expect(attemptOf("cup-2026-W51", entryRef("cup-2026-W51", 12))).toBe(12);
    for (const ref of ["cup-2026-W51", "cup-2026-W51:", "cup-2026-W51:0", "cup-2026-W51:-1", "cup-2026-W51:1.5", "cup-2026-W51:x", "cup-2026-W51:1:2", "cup-2026-W5:1", "cup-2026-W511:1", " cup-2026-W51:1", "cup-2026-W51:01"]) {
      expect(() => attemptOf("cup-2026-W51", ref), ref).toThrow("is not the key of an entry fee of cup-2026-W51");
    }
  });

  it("a prize is keyed by the cup alone", () => {
    expect(prizeRef("cup-2026-W51")).toBe("cup-2026-W51");
  });
});
