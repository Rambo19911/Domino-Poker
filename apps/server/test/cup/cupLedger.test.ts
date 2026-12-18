import { describe, expect, it } from "vitest";

import { entryRef, prizeRef } from "../../src/cup/cupLedger.js";

describe("Weekly Cup ledger refs", () => {
  it("a fee and its refund are keyed by cup and attempt", () => {
    expect(entryRef("cup-2026-W51", 1)).toBe("cup-2026-W51:1");
    expect(entryRef("cup-2026-W51", 2)).toBe("cup-2026-W51:2");
  });

  it("a prize is keyed by the cup alone", () => {
    expect(prizeRef("cup-2026-W51")).toBe("cup-2026-W51");
  });
});
