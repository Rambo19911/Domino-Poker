import { describe, expect, it } from "vitest";

import { attemptOf, cupLedgerRow, donationIdOf, donationRef, entryRef, prizeRef } from "../../src/cup/cupLedger.js";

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

  it("a donation and its refund are keyed by cup and donation, and the donation is read back from that key alone", () => {
    const id = "0b0e4a3c-6f0e-4b3a-9f53-2a8f5f0c7d11";
    expect(donationRef("cup-2026-W51", id)).toBe(`cup-2026-W51:${id}`);
    expect(donationIdOf("cup-2026-W51", donationRef("cup-2026-W51", id))).toBe(id);
    for (const ref of ["cup-2026-W51", "cup-2026-W51:", `cup-2026-W5:${id}`, `cup-2026-W511:${id}`]) {
      expect(() => donationIdOf("cup-2026-W51", ref), ref).toThrow("is not the key of a donation to cup-2026-W51");
    }
  });

  it("a ledger row is read by its reason, and one that is not the cup's is refused", () => {
    const row = (reason: string, ref: string) => cupLedgerRow("cup-2026-W51", { user_id: "u", reason, ref, delta: 7 });
    expect(row("cup_entry", "cup-2026-W51:2")).toEqual({ reason: "cup_entry", userId: "u", attempt: 2, delta: 7 });
    // An id that looks like an attempt is still a donation's.
    expect(row("cup_donation", "cup-2026-W51:2")).toEqual({ reason: "cup_donation", userId: "u", donationId: "2", delta: 7 });
    expect(row("cup_donation_refund", "cup-2026-W51:2")).toEqual({ reason: "cup_donation_refund", userId: "u", donationId: "2", delta: 7 });
    expect(row("cup_prize", "cup-2026-W51")).toEqual({ reason: "cup_prize", userId: "u", delta: 7 });
    expect(() => row("slot_bet", "cup-2026-W51")).toThrow();
  });

  it("a prize is keyed by the cup alone", () => {
    expect(prizeRef("cup-2026-W51")).toBe("cup-2026-W51");
  });
});
