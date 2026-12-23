import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import type { EntryState } from "../../src/cup/entry.js";
import { decideSettlement, type CupLedgerRow, type SettlementEntry, type SettlementFacts } from "../../src/cup/settle.js";

const FEE = CUP_CONFIG.entryFee;
const TERMS = { entryFee: FEE, guarantee: CUP_CONFIG.guarantee };

const entry = (userId: string, state: EntryState, finalPlace: number | null = null, attempt = 1): SettlementEntry => ({ userId, attempt, state, finalPlace });
const fee = (userId: string, attempt = 1, amount = FEE): CupLedgerRow => ({ reason: "cup_entry", userId, attempt, delta: -amount });
const back = (userId: string, attempt = 1, amount = FEE): CupLedgerRow => ({ reason: "cup_refund", userId, attempt, delta: amount });
const prize = (userId: string, amount: number): CupLedgerRow => ({ reason: "cup_prize", userId, delta: amount });

/**
 * A cup whose final is over: a field of nine (four finalists, five who went out)
 * and two who did not check in. Eleven fees are held, so the pool is 420 000.
 */
const FINALISTS = [entry("f1", "finalist", 1), entry("f2", "finalist", 2), entry("f3", "finalist", 3), entry("f4", "finalist", 4)];
const OUT = ["o1", "o2", "o3", "o4", "o5"].map((userId) => entry(userId, "eliminated"));
const ABSENT = [entry("n1", "no_show"), entry("n2", "no_show")];
const ENTRIES = [...FINALISTS, ...OUT, ...ABSENT];
const FEES = ENTRIES.map((row) => fee(row.userId));
const PRIZES = [
  { userId: "f1", place: 1, amount: 210_000 },
  { userId: "f2", place: 2, amount: 105_000 },
  { userId: "f3", place: 3, amount: 63_000 },
  { userId: "f4", place: 4, amount: 42_000 }
];
const PAID_OUT = PRIZES.map((row) => prize(row.userId, row.amount));

const finished = (changes: Partial<Omit<SettlementFacts, "cup">> = {}, terms = TERMS): SettlementFacts => ({
  cup: { state: "finished", ...terms },
  entries: ENTRIES,
  donations: [],
  ledger: FEES,
  ...changes
});
const cancelled = (entries: readonly SettlementEntry[], ledger: readonly CupLedgerRow[]): SettlementFacts => ({
  cup: { state: "cancelled", ...TERMS },
  entries,
  donations: [],
  ledger
});

describe("decideSettlement, T7: a cup whose final is over", () => {
  it("pays the four finalists the split of the pool of everyone whose fee the cup holds, no-shows included", () => {
    expect(decideSettlement(finished())).toEqual({ kind: "pay", prizes: PRIZES });
  });

  it("gives each place its prize whatever order the rows come in", () => {
    const shuffled = [OUT[0]!, FINALISTS[3]!, ABSENT[0]!, FINALISTS[0]!, ...OUT.slice(1), FINALISTS[2]!, ABSENT[1]!, FINALISTS[1]!];
    expect(decideSettlement(finished({ entries: shuffled }))).toEqual({ kind: "pay", prizes: PRIZES });
  });

  it("builds the pool from the cup's own fee and guarantee", () => {
    const terms = { entryFee: 100, guarantee: 1_003 };
    const ledger = ENTRIES.map((row) => fee(row.userId, 1, 100));
    // 1 003 + 11 × 100 = 2 103: the floors are 1 051, 525, 315, 210, and two coins are left for the champion.
    expect(decideSettlement(finished({ ledger }, terms))).toEqual({
      kind: "pay",
      prizes: [
        { userId: "f1", place: 1, amount: 1_053 },
        { userId: "f2", place: 2, amount: 525 },
        { userId: "f3", place: 3, amount: 315 },
        { userId: "f4", place: 4, amount: 210 }
      ]
    });
  });

  it("tells the pool of the cup's own fee and guarantee once it is paid", () => {
    const terms = { entryFee: 100, guarantee: 1_003 };
    const ledger = [...ENTRIES.map((row) => fee(row.userId, 1, 100)), prize("f1", 1_053), prize("f2", 525), prize("f3", 315), prize("f4", 210)];
    expect(decideSettlement(finished({ ledger }, terms))).toMatchObject({ kind: "paid", pool: 2_103 });
  });

  it("pays only the prizes the ledger does not hold yet", () => {
    expect(decideSettlement(finished({ ledger: [...FEES, PAID_OUT[0]!, PAID_OUT[2]!] }))).toEqual({ kind: "pay", prizes: [PRIZES[1], PRIZES[3]] });
    expect(decideSettlement(finished({ ledger: [...FEES, ...PAID_OUT.slice(0, 3)] }))).toEqual({ kind: "pay", prizes: [PRIZES[3]] });
  });

  it("is paid once every prize is in the ledger and the fees fit: the pool, and who got what", () => {
    expect(decideSettlement(finished({ ledger: [...FEES, ...PAID_OUT] }))).toEqual({ kind: "paid", pool: 420_000, prizes: PRIZES });
  });

  it("an earlier attempt that was withdrawn and returned changes nothing", () => {
    const again = ENTRIES.map((row) => (row.userId === "o1" ? entry("o1", "eliminated", null, 2) : row));
    const ledger = [fee("o1", 1), back("o1", 1), ...FEES.map((row) => (row.userId === "o1" ? fee("o1", 2) : row))];
    expect(decideSettlement(finished({ entries: again, ledger }))).toEqual({ kind: "pay", prizes: PRIZES });
    expect(decideSettlement(finished({ entries: again, ledger: [...ledger, ...PAID_OUT] }))).toEqual({ kind: "paid", pool: 420_000, prizes: PRIZES });
  });

  it.each<[string, EntryState]>([
    ["was opened and never became an entry", "pending"],
    ["was withdrawn", "withdrawn"]
  ])("waits, and pays nothing, while a fee is held for an attempt that %s: registration returns it", (_what, state) => {
    const entries = [...ENTRIES, entry("late", state), entry("later", state, null, 2)];
    const ledger = [...FEES, fee("late"), fee("later", 1), back("later", 1), fee("later", 2)];
    expect(decideSettlement(finished({ entries, ledger }))).toEqual({ kind: "wait", fees: [{ userId: "late", attempt: 1, amount: FEE }, { userId: "later", attempt: 2, amount: FEE }] });
    expect(decideSettlement(finished({ entries, ledger: [...ledger, ...PAID_OUT] }))).toEqual({ kind: "wait", fees: [{ userId: "late", attempt: 1, amount: FEE }, { userId: "later", attempt: 2, amount: FEE }] });
    // Once registration has returned them, the cup is settled as if they had never been.
    const returned = [...ledger, back("late"), back("later", 2)];
    expect(decideSettlement(finished({ entries, ledger: returned }))).toEqual({ kind: "pay", prizes: PRIZES });
    expect(decideSettlement(finished({ entries, ledger: [...returned, ...PAID_OUT] }))).toEqual({ kind: "paid", pool: 420_000, prizes: PRIZES });
  });

  it("waits for a single such fee as for many", () => {
    const entries = [...ENTRIES, entry("late", "pending")];
    expect(decideSettlement(finished({ entries, ledger: [...FEES, fee("late")] }))).toEqual({ kind: "wait", fees: [{ userId: "late", attempt: 1, amount: FEE }] });
  });

  it("stops when the fee that is held is of an attempt the entry has left behind: registration returns only the entry's own", () => {
    // The account's first fee never came back; its second attempt was withdrawn and returned.
    const entries = [...ENTRIES, entry("back", "withdrawn", null, 2)];
    const ledger = [...FEES, fee("back", 1), fee("back", 2), back("back", 2)];
    expect(decideSettlement(finished({ entries, ledger }))).toEqual({
      kind: "stop",
      problem: "the cup holds 240000 in fees, and 11 entries at 20000 are 220000"
    });
  });

  it.each<[string, readonly CupLedgerRow[], string]>([
    ["an entry holds a place and the ledger holds no fee for it", FEES.slice(1), "the cup holds 200000 in fees, and 11 entries at 20000 are 220000"],
    ["the fee of an entry that holds a place was returned", [...FEES, back("o2")], "the cup holds 200000 in fees, and 11 entries at 20000 are 220000"],
    ["a fee is not the cup's fee", [...FEES.slice(1), fee("f1", 1, FEE - 1)], "the cup holds 219999 in fees, and 11 entries at 20000 are 220000"],
    ["a fee is held for an attempt that is not the entry's", [...FEES, fee("o3", 2)], "the cup holds 240000 in fees, and 11 entries at 20000 are 220000"],
    ["a fee is held for an account that has no entry", [...FEES, fee("stranger")], "the cup holds 240000 in fees, and 11 entries at 20000 are 220000"]
  ])("stops, and pays nothing, when %s", (_what, ledger, problem) => {
    expect(decideSettlement(finished({ ledger }))).toEqual({ kind: "stop", problem });
    // Not even when every prize is in the ledger already does such a cup become paid.
    expect(decideSettlement(finished({ ledger: [...ledger, ...PAID_OUT] }))).toEqual({ kind: "stop", problem });
  });

  it.each<[string, readonly CupLedgerRow[]]>([
    ["a prize in the ledger is not the prize of its place", [prize("f2", 105_001)]],
    ["the prizes of two places are swapped", [prize("f1", 105_000), prize("f2", 210_000), PAID_OUT[2]!, PAID_OUT[3]!]],
    ["someone who is not a finalist has a prize", [prize("o1", 1)]],
    ["an account with no entry has a prize", [...PAID_OUT, prize("stranger", 5)]]
  ])("stops, and pays nothing more, when %s", (_what, prizes) => {
    const decision = decideSettlement(finished({ ledger: [...FEES, ...prizes] }));
    expect(decision.kind).toBe("stop");
    expect(decision).toMatchObject({ problem: expect.stringMatching(/^the ledger holds prizes of \d+ for the cup, in \d rows?; the pool of 420000 is split 210000, 105000, 63000, 42000$/u) });
  });

  it("says what the ledger holds when the prizes do not fit", () => {
    expect(decideSettlement(finished({ ledger: [...FEES, prize("f1", 210_000), prize("o1", 7)] }))).toEqual({
      kind: "stop",
      problem: "the ledger holds prizes of 210007 for the cup, in 2 rows; the pool of 420000 is split 210000, 105000, 63000, 42000"
    });
    expect(decideSettlement(finished({ ledger: [...FEES, prize("f4", 41_999)] }))).toEqual({
      kind: "stop",
      problem: "the ledger holds prizes of 41999 for the cup, in 1 row; the pool of 420000 is split 210000, 105000, 63000, 42000"
    });
  });

  it.each<[string, readonly SettlementEntry[]]>([
    ["only three finalists", [...FINALISTS.slice(0, 3), entry("f4", "eliminated"), ...OUT, ...ABSENT]],
    ["two champions", [entry("f1", "finalist", 1), entry("f2", "finalist", 1), ...FINALISTS.slice(2), ...OUT, ...ABSENT]],
    ["a finalist without a place", [entry("f1", "finalist"), ...FINALISTS.slice(1), ...OUT, ...ABSENT]],
    ["five finalists", [...ENTRIES.filter((row) => row.userId !== "o1"), entry("o1", "finalist", 5)]]
  ])("stops when the final does not hold the places 1 to 4: %s", (_what, entries) => {
    const decision = decideSettlement(finished({ entries }));
    expect(decision).toMatchObject({ kind: "stop", problem: expect.stringMatching(/^the finalists hold the places [\d,]*, not 1,2,3,4$/u) });
  });

  it("names the places it found", () => {
    const entries = [entry("f1", "finalist", 2), entry("f2", "finalist", 1), entry("f3", "finalist", 2), ...OUT, ...ABSENT];
    expect(decideSettlement(finished({ entries }))).toEqual({ kind: "stop", problem: "the finalists hold the places 1,2,2, not 1,2,3,4" });
  });
});

describe("decideSettlement, T8: a cup that was cancelled", () => {
  const CAME = ["c1", "c2", "c3"].map((userId) => entry(userId, "checked_in"));
  const MISSED = [entry("n1", "no_show")];
  const held = (userId: string, attempt = 1, amount = FEE) => ({ userId, attempt, amount });

  it("returns every fee it holds: of those who checked in and of those who did not", () => {
    const entries = [...CAME, ...MISSED];
    expect(decideSettlement(cancelled(entries, entries.map((row) => fee(row.userId))))).toEqual({
      kind: "refund",
      fees: [held("c1"), held("c2"), held("c3"), held("n1")]
    });
  });

  it("returns the fee of whoever holds one, wherever in its life the cup was cancelled", () => {
    const entries = [entry("p", "playing"), entry("e", "eliminated"), entry("f", "finalist", 1), entry("r", "registered"), entry("c", "checked_in"), entry("n", "no_show")];
    expect(decideSettlement(cancelled(entries, entries.map((row) => fee(row.userId))))).toEqual({
      kind: "refund",
      fees: ["p", "e", "f", "r", "c", "n"].map((userId) => held(userId))
    });
  });

  it("returns what was taken, to the attempt it was taken for", () => {
    const entries = [entry("a", "checked_in", null, 3), entry("b", "checked_in")];
    const ledger = [fee("a", 1), back("a", 1), fee("a", 2), back("a", 2), fee("a", 3, 700), fee("b", 1, 900)];
    expect(decideSettlement(cancelled(entries, ledger))).toEqual({ kind: "refund", fees: [held("a", 3, 700), held("b", 1, 900)] });
  });

  it("returns a fee that is held without a place too: nothing of a cancelled cup stays held", () => {
    const entries = [...CAME, entry("late", "pending"), entry("gone", "withdrawn")];
    const ledger = [...CAME.map((row) => fee(row.userId)), fee("late"), fee("gone")];
    expect(decideSettlement(cancelled(entries, ledger))).toMatchObject({ kind: "refund", fees: [held("c1"), held("c2"), held("c3"), held("late"), held("gone")] });
  });

  it("returns only the fees that are not back yet", () => {
    const entries = [...CAME, ...MISSED];
    const ledger = [...entries.map((row) => fee(row.userId)), back("c2"), back("n1")];
    expect(decideSettlement(cancelled(entries, ledger))).toEqual({ kind: "refund", fees: [held("c1"), held("c3")] });
    // The last one of them is returned like the first.
    expect(decideSettlement(cancelled(entries, [...ledger, back("c1")]))).toEqual({ kind: "refund", fees: [held("c3")] });
  });

  it("is refunded once nothing is held: every fee has its refund, or nobody ever paid", () => {
    const entries = [...CAME, ...MISSED];
    const ledger = entries.flatMap((row) => [fee(row.userId), back(row.userId)]);
    expect(decideSettlement(cancelled(entries, ledger))).toEqual({ kind: "refunded" });
    expect(decideSettlement(cancelled([], []))).toEqual({ kind: "refunded" });
    expect(decideSettlement(cancelled([entry("x", "withdrawn")], [fee("x"), back("x")]))).toEqual({ kind: "refunded" });
  });

  it("stops when a refund is not the fee that was taken", () => {
    const entries = [...CAME];
    const ledger = [...CAME.flatMap((row) => [fee(row.userId), back(row.userId)]).slice(0, -1), back("c3", 1, FEE + 5)];
    expect(decideSettlement(cancelled(entries, ledger))).toEqual({ kind: "stop", problem: "fees and refunds of the cancelled cup add up to 5, not to 0" });
    // A refund that is less than the fee leaves coins held that no row is left to return.
    const short = [...CAME.flatMap((row) => [fee(row.userId), back(row.userId)]).slice(0, -1), back("c3", 1, FEE - 5)];
    expect(decideSettlement(cancelled(entries, short))).toEqual({ kind: "stop", problem: "fees and refunds of the cancelled cup add up to -5, not to 0" });
    // A refund with no fee to return is no better.
    expect(decideSettlement(cancelled(entries, [back("c1")]))).toEqual({ kind: "stop", problem: "fees and refunds of the cancelled cup add up to 20000, not to 0" });
  });

  it("stops before it returns anything when the ledger holds a prize of the cancelled cup", () => {
    const entries = [...CAME];
    const ledger = [...CAME.map((row) => fee(row.userId)), prize("c1", 5)];
    expect(decideSettlement(cancelled(entries, ledger))).toEqual({ kind: "stop", problem: "the ledger holds 1 prize of the cancelled cup" });
    const returned = [...CAME.flatMap((row) => [fee(row.userId), back(row.userId)]), prize("c1", 5), prize("c2", 5)];
    expect(decideSettlement(cancelled(entries, returned))).toEqual({ kind: "stop", problem: "the ledger holds 2 prizes of the cancelled cup" });
  });
});
