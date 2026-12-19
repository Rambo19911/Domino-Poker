import { describe, expect, it } from "vitest";

import { cup } from "../../src/index.js";

const NOW = Date.parse("2026-12-19T09:30:00Z");
const { pauseAfterMs, entryFee: FEE } = cup.CUP_CONFIG;
const PROBLEM = "5 entries play, the stage has 4";

const allowed = { allowed: true };
const refused = (reason: cup.AdminRefusal) => ({ allowed: false, reason });

describe("resuming a cup that was stopped: only a stop is lifted, and only while a server conducts the cups", () => {
  it("a stopped cup whose conductor wrote a moment ago is resumed", () => {
    expect(cup.decideResume({ halted: PROBLEM, aliveAt: NOW - 2_000, now: NOW })).toEqual(allowed);
    expect(cup.decideResume({ halted: PROBLEM, aliveAt: NOW - pauseAfterMs + 1, now: NOW })).toEqual(allowed);
  });

  it("a cup that is not stopped has nothing to resume", () => {
    expect(cup.decideResume({ halted: null, aliveAt: NOW, now: NOW })).toEqual(refused("cup_not_halted"));
  });

  it("while nobody conducts the cups (the outage is not over) the stop stays: nobody would act on its lifting", () => {
    expect(cup.decideResume({ halted: PROBLEM, aliveAt: NOW - pauseAfterMs, now: NOW })).toEqual(refused("conductor_down"));
    expect(cup.decideResume({ halted: PROBLEM, aliveAt: NOW - 20 * 60_000, now: NOW })).toEqual(refused("conductor_down"));
    expect(cup.decideResume({ halted: PROBLEM, aliveAt: undefined, now: NOW })).toEqual(refused("conductor_down"));
  });
});

describe("cancelling a cup by hand: any cup whose money is not paid, and no cup that is being paid", () => {
  const facts = (state: cup.CupState, halted: string | null = null, prizesInLedger = 0) => ({ state, halted, prizesInLedger });

  it.each<cup.CupState>(["registration", "check_in", "running"])("a cup in %s is cancelled, stopped or not", (state) => {
    expect(cup.decideAdminCancel(facts(state))).toEqual(allowed);
    expect(cup.decideAdminCancel(facts(state, PROBLEM))).toEqual(allowed);
  });

  it("a finished cup is cancelled only while it is stopped: otherwise its prizes are being paid this very moment", () => {
    expect(cup.decideAdminCancel(facts("finished", PROBLEM))).toEqual(allowed);
    expect(cup.decideAdminCancel(facts("finished"))).toEqual(refused("cup_being_paid"));
  });

  it("a cup that has a prize in the ledger is not cancelled: its fees could never all come back as a refund", () => {
    expect(cup.decideAdminCancel(facts("finished", PROBLEM, 1))).toEqual(refused("prizes_in_ledger"));
  });

  it("a paid cup is over, and a cancelled one is cancelled already", () => {
    expect(cup.decideAdminCancel(facts("paid"))).toEqual(refused("cup_paid"));
    expect(cup.decideAdminCancel(facts("cancelled"))).toEqual(refused("cup_cancelled"));
    expect(cup.decideAdminCancel(facts("refunded"))).toEqual(refused("cup_cancelled"));
  });
});

describe("trying a settlement again: only one that waits", () => {
  const wait: cup.Settlement = { kind: "wait", fees: [{ userId: "late", attempt: 1, amount: FEE }] };

  it("a finished cup whose settlement waits for fees registration has not returned is tried again", () => {
    expect(cup.decideSettlementRetry({ state: "finished", halted: null, settlement: wait })).toEqual(allowed);
  });

  it("a cup that is neither finished nor cancelled has no settlement", () => {
    for (const state of ["registration", "check_in", "running", "paid", "refunded"] as const) {
      expect(cup.decideSettlementRetry({ state, halted: null, settlement: undefined })).toEqual(refused("cup_not_settling"));
    }
  });

  it("a stopped cup is resumed or cancelled first: its numbers did not fit", () => {
    expect(cup.decideSettlementRetry({ state: "finished", halted: PROBLEM, settlement: wait })).toEqual(refused("cup_halted"));
  });

  it("a settlement that waits for nothing goes on by itself", () => {
    const others: cup.Settlement[] = [
      { kind: "pay", prizes: [] },
      { kind: "refund", fees: [] },
      { kind: "refunded" },
      { kind: "paid", pool: 1, prizes: [] },
      { kind: "stop", problem: PROBLEM }
    ];
    for (const settlement of others) {
      expect(cup.decideSettlementRetry({ state: "finished", halted: null, settlement })).toEqual(refused("settlement_not_waiting"));
    }
    expect(cup.decideSettlementRetry({ state: "cancelled", halted: null, settlement: undefined })).toEqual(refused("settlement_not_waiting"));
  });
});

describe("the fees a cup holds, from its ledger rows", () => {
  const fee = (userId: string, attempt = 1): cup.CupLedgerRow => ({ reason: "cup_entry", userId, attempt, delta: -FEE });
  const back = (userId: string, attempt = 1): cup.CupLedgerRow => ({ reason: "cup_refund", userId, attempt, delta: FEE });

  it("every fee taken and not returned, by its attempt; a prize is no fee", () => {
    const ledger = [fee("a"), fee("b"), back("b"), fee("b", 2), { reason: "cup_prize" as const, userId: "a", delta: 5 }];
    expect(cup.heldFees(ledger)).toEqual([
      { userId: "a", attempt: 1, amount: FEE },
      { userId: "b", attempt: 2, amount: FEE }
    ]);
    expect(cup.heldFees([])).toEqual([]);
  });

  it("a refund of another account's attempt returns nothing of this one", () => {
    expect(cup.heldFees([fee("a"), back("b")])).toEqual([{ userId: "a", attempt: 1, amount: FEE }]);
    expect(cup.heldFees([fee("a", 2), back("a", 1)])).toEqual([{ userId: "a", attempt: 2, amount: FEE }]);
  });
});

describe("accounts of a cup that logged in from one address: a flag for the admin, nothing more (decision 16)", () => {
  const login = (userId: string, ip: string) => ({ userId, ip });

  it("two accounts that share an address are flagged with each other; one alone is not flagged", () => {
    const flags = cup.sharedIpFlags({ logins: [login("a", "10.0.0.1"), login("b", "10.0.0.1"), login("c", "10.0.0.2")], tables: [] });
    expect(flags.get("a")).toEqual({ ips: ["10.0.0.1"], with: ["b"], sameTable: [] });
    expect(flags.get("b")).toEqual({ ips: ["10.0.0.1"], with: ["a"], sameTable: [] });
    expect(flags.has("c")).toBe(false);
  });

  it("an account seen at two addresses is flagged with everyone it shares either with, each once, in order", () => {
    const flags = cup.sharedIpFlags({
      logins: [login("a", "10.0.0.2"), login("a", "10.0.0.1"), login("c", "10.0.0.2"), login("b", "10.0.0.1"), login("b", "10.0.0.2")],
      tables: []
    });
    expect(flags.get("a")).toEqual({ ips: ["10.0.0.1", "10.0.0.2"], with: ["b", "c"], sameTable: [] });
    expect(flags.get("c")).toEqual({ ips: ["10.0.0.2"], with: ["a", "b"], sameTable: [] });
  });

  it("an account's own logins from one address many times are no sharing", () => {
    expect(cup.sharedIpFlags({ logins: [login("a", "10.0.0.1"), login("a", "10.0.0.1")], tables: [] }).size).toBe(0);
  });

  it("those of them the draw put at one table are named as such, in any stage", () => {
    const flags = cup.sharedIpFlags({
      logins: [login("a", "10.0.0.1"), login("b", "10.0.0.1"), login("c", "10.0.0.1")],
      tables: [
        { stage: 0, tableNo: 1, userIds: ["a", "x", "b"] },
        { stage: 0, tableNo: 2, userIds: ["c", "y"] },
        { stage: 1, tableNo: 1, userIds: ["c", "b"] }
      ]
    });
    expect(flags.get("a")).toEqual({ ips: ["10.0.0.1"], with: ["b", "c"], sameTable: ["b"] });
    expect(flags.get("b")).toEqual({ ips: ["10.0.0.1"], with: ["a", "c"], sameTable: ["a", "c"] });
    expect(flags.get("c")).toEqual({ ips: ["10.0.0.1"], with: ["a", "b"], sameTable: ["b"] });
  });
});

describe("the reason an admin cancels with", () => {
  it("is kept by the database beside the reasons the server cancels for; a client words the ones it knows", () => {
    expect(cup.CUP_CANCEL_REASONS).toEqual([...cup.CANCEL_REASONS, "admin"]);
    expect(cup.CANCEL_REASONS).not.toContain("admin");
  });
});
