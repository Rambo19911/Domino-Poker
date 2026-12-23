import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { decideDonation, donationAmount, donationRepair, DONATION_CHOICES, DONATION_STATES, type DonationState } from "../../src/cup/donation.js";
import { CUP_STATES, type Cup, type CupState } from "../../src/cup/lifecycle.js";
import { intoFund, paidEntries, prizePool, prizes } from "../../src/cup/payout.js";
import { decideSettlement, heldDonations, heldFees, type CupLedgerRow, type SettlementDonation, type SettlementEntry, type SettlementFacts } from "../../src/cup/settle.js";
import { cupView } from "../../src/cup/view.js";

const FEE = CUP_CONFIG.entryFee;
const TERMS = { entryFee: FEE, guarantee: CUP_CONFIG.guarantee };
const START = Date.parse("2026-12-19T08:00:00Z");
const CUP: Cup = {
  id: "cup-2026-W51",
  game: "poker",
  localStart: "2026-12-19T10:00",
  timeZone: "Europe/Riga",
  startsAt: START,
  state: "registration",
  rev: 0,
  ...TERMS,
  seedCommitment: null,
  cancelReason: null
};
const HOUR = 3_600_000;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

describe("a donation's amount", () => {
  it("is a whole, even number of coins: only such a number has a half", () => {
    expect([2, 50_000, 250_000, 1_000_000].map(donationAmount)).toEqual([2, 50_000, 250_000, 1_000_000]);
    for (const wrong of [0, -2, 1, 50_001, 2.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60]) {
      expect(() => donationAmount(wrong), String(wrong)).toThrow("is not the amount of a donation");
    }
  });
});

describe("the amounts a player may give", () => {
  it("are three, and what each adds to the prizes is what the fund grows by", () => {
    expect(DONATION_CHOICES).toEqual([50_000, 250_000, 1_000_000]);
    expect(DONATION_CHOICES.map(intoFund)).toEqual([25_000, 125_000, 500_000]);
    for (const donated of DONATION_CHOICES) {
      expect(prizePool({ entries: 3, donated }, TERMS) - prizePool({ entries: 3 }, TERMS)).toBe(intoFund(donated));
    }
  });
});

describe("the fund", () => {
  it("is the guarantee, the fees and half of what was donated", () => {
    expect(prizePool({ entries: 11 }, TERMS)).toBe(420_000);
    expect(prizePool({ entries: 11, donated: donationAmount(50_000) }, TERMS)).toBe(445_000);
    expect(prizePool({ entries: 0, donated: donationAmount(2) }, { entryFee: 100, guarantee: 1_000 })).toBe(1_001);
    expect(prizes({ entries: 11, donated: donationAmount(50_002) }, TERMS)).toEqual([222_501, 111_250, 66_750, 44_500]);
  });

  it("without a donation is the number it always was", () => {
    for (let paid = 0; paid <= 100; paid += 1) {
      expect(prizePool({ entries: paid }, TERMS)).toBe(prizePool(paid, TERMS));
      expect(prizes({ entries: paid }, TERMS)).toEqual(prizes(paid, TERMS));
    }
  });

  it("of a paid cup still tells how many had paid, from any one prize, though fewer entries are left", () => {
    const donated = donationAmount(1_300_000);
    prizes({ entries: 12, donated }, TERMS).forEach((amount, index) => {
      expect(paidEntries(3, { place: index + 1, amount }, TERMS, donated)).toBe(12);
    });
  });

  it("is the number the lobby shows, with its split", () => {
    const { cup } = cupView({ cup: CUP, field: { entries: 11, checkedIn: 0, donated: donationAmount(50_000) }, now: START - 48 * HOUR });
    expect(cup).toMatchObject({ entries: 11, prizePool: 445_000, prizes: [222_500, 111_250, 66_750, 44_500] });
  });

  it("is the number told of a paid cup", () => {
    const field = { entries: 11, checkedIn: 9, donated: donationAmount(50_000) };
    const { last } = cupView({ cup: CUP, field: { entries: 0, checkedIn: 0 }, now: START, last: { ...CUP, id: "cup-2026-W50", state: "paid", field, places: [], seed: "aa", seedCommitment: "bb" } });
    expect(last).toMatchObject({ state: "paid", prizePool: 445_000 });
  });
});

describe("decideDonation", () => {
  const amount = donationAmount(50_000);
  const ask = { cup: CUP, now: START - 48 * HOUR, balance: 50_000, wanted: { cupId: CUP.id, amount }, donation: undefined };
  const existing = (state: DonationState) => ({ cupId: CUP.id, amount, state });

  it("takes the coins until the cup starts, in check-in too", () => {
    expect(decideDonation(ask)).toEqual({ kind: "pay", cupStates: ["registration", "check_in"] });
    expect(decideDonation({ ...ask, cup: { ...CUP, state: "check_in" }, now: START - 1 })).toMatchObject({ kind: "pay" });
    expect(decideDonation({ ...ask, cup: { ...CUP, state: "check_in" }, now: START })).toEqual({ kind: "refuse", reason: "closed" });
    for (const state of CUP_STATES.filter((other) => other !== "registration" && other !== "check_in")) {
      expect(decideDonation({ ...ask, cup: { ...CUP, state } }), state).toEqual({ kind: "refuse", reason: "closed" });
    }
  });

  it("refuses another cup than the current one, and more than the account has", () => {
    expect(decideDonation({ ...ask, wanted: { cupId: "cup-2026-W50", amount } })).toEqual({ kind: "refuse", reason: "not_current" });
    expect(decideDonation({ ...ask, balance: 49_999 })).toEqual({ kind: "refuse", reason: "insufficient_coins" });
  });

  it("asked again: a donation in the fund stays in it, one that came back stays back, one whose coins were never taken goes on", () => {
    expect(decideDonation({ ...ask, donation: existing("confirmed"), balance: 0, now: START + HOUR })).toEqual({ kind: "done" });
    expect(decideDonation({ ...ask, donation: existing("refunded") })).toEqual({ kind: "refuse", reason: "closed" });
    expect(decideDonation({ ...ask, donation: existing("pending") })).toMatchObject({ kind: "pay" });
  });

  it("refuses one id for two amounts or for two cups", () => {
    for (const state of DONATION_STATES) {
      expect(decideDonation({ ...ask, donation: { ...existing(state), amount: donationAmount(2) } })).toEqual({ kind: "refuse", reason: "mismatch" });
      expect(decideDonation({ ...ask, donation: { ...existing(state), cupId: "cup-2026-W50" } })).toEqual({ kind: "refuse", reason: "mismatch" });
    }
  });
});

describe("donationRepair: what a donation needs next, from the ledger and the cup", () => {
  const taken = { amount: 50_000, returned: false };
  const back = { amount: 50_000, returned: true };

  it.each<[CupState, DonationState, ReturnType<typeof donationRepair>["kind"]]>([
    ["registration", "pending", "move"],
    ["check_in", "pending", "move"],
    ["running", "pending", "refund"],
    ["finished", "pending", "refund"],
    ["paid", "pending", "refund"],
    ["cancelled", "pending", "refund"],
    ["refunded", "pending", "refund"],
    ["registration", "confirmed", "none"],
    ["check_in", "confirmed", "none"],
    ["running", "confirmed", "none"],
    ["finished", "confirmed", "none"],
    ["paid", "confirmed", "none"],
    ["cancelled", "confirmed", "refund"],
    ["refunded", "confirmed", "refund"]
  ])("in a cup in %s a donation that is %s and was paid for: %s", (cupState, state, kind) => {
    expect(donationRepair({ cupState, state, payment: taken }).kind).toBe(kind);
  });

  it("goes into the fund only while the cup is open, and comes back whole", () => {
    expect(donationRepair({ cupState: "check_in", state: "pending", payment: taken })).toEqual({ kind: "move", from: "pending", to: "confirmed", cupStates: ["registration", "check_in"] });
    expect(donationRepair({ cupState: "cancelled", state: "confirmed", payment: taken })).toEqual({ kind: "refund", amount: 50_000 });
  });

  it("whose coins are back is marked so, and never before", () => {
    for (const state of ["pending", "confirmed"] as const) {
      expect(donationRepair({ cupState: "cancelled", state, payment: back })).toMatchObject({ kind: "move", from: state, to: "refunded" });
    }
    expect(donationRepair({ cupState: "cancelled", state: "refunded", payment: back })).toEqual({ kind: "none" });
  });

  it("nothing is due for one whose coins were never taken", () => {
    for (const cupState of CUP_STATES) {
      expect(donationRepair({ cupState, state: "pending", payment: undefined })).toEqual({ kind: "none" });
    }
  });
});

// ---- the settlement ----

const entry = (userId: string, state: SettlementEntry["state"], finalPlace: number | null = null): SettlementEntry => ({ userId, attempt: 1, state, finalPlace });
const ENTRIES = [
  ...["f1", "f2", "f3", "f4"].map((userId, index) => entry(userId, "finalist", index + 1)),
  ...["o1", "o2", "o3", "o4", "o5"].map((userId) => entry(userId, "eliminated")),
  ...["n1", "n2"].map((userId) => entry(userId, "no_show"))
];
const FEES = ENTRIES.map((row): CupLedgerRow => ({ reason: "cup_entry", userId: row.userId, attempt: 1, delta: -FEE }));
const FEES_BACK = ENTRIES.map((row): CupLedgerRow => ({ reason: "cup_refund", userId: row.userId, attempt: 1, delta: FEE }));

const gift = (userId: string, donationId: string, amount: number, state: DonationState = "confirmed"): SettlementDonation => ({ userId, donationId, amount: donationAmount(amount), state });
const taken = (row: SettlementDonation): CupLedgerRow => ({ reason: "cup_donation", userId: row.userId, donationId: row.donationId, delta: -row.amount });
const returned = (row: SettlementDonation): CupLedgerRow => ({ reason: "cup_donation_refund", userId: row.userId, donationId: row.donationId, delta: row.amount });
const held = ({ userId, donationId, amount }: SettlementDonation) => ({ userId, donationId, amount: amount as number });

/** Five donations: two by a player of the cup who is a finalist, one by a no-show, two by accounts that have no entry. */
const FIVE = [gift("f1", "d1", 50_000), gift("f1", "d2", 250_000), gift("n1", "d1", 1_000_000), gift("s1", "d1", 2), gift("s2", "d1", 50_000)];

const settling = (state: "finished" | "cancelled", donations: readonly SettlementDonation[], ledger: readonly CupLedgerRow[]): SettlementFacts => ({
  cup: { state, ...TERMS },
  entries: ENTRIES,
  donations,
  ledger
});

describe("decideSettlement of a finished cup with donations", () => {
  it.each([0, 1, 5])("%i donations: the prizes are the fund to the coin, and once they are in the ledger the cup is paid", (count) => {
    const donations = FIVE.slice(0, count);
    const ledger = [...FEES, ...donations.map(taken)];
    const fund = 420_000 + sum(donations.map((row) => row.amount)) / 2;

    const due = decideSettlement(settling("finished", donations, ledger));

    expect(due.kind).toBe("pay");
    const decided = due.kind === "pay" ? due.prizes : [];
    expect(sum(decided.map((prize) => prize.amount))).toBe(fund);
    const paidOut = decided.map((prize): CupLedgerRow => ({ reason: "cup_prize", userId: prize.userId, delta: prize.amount }));
    expect(decideSettlement(settling("finished", donations, [...ledger, ...paidOut]))).toEqual({ kind: "paid", pool: fund, prizes: decided });
  });

  it("waits for one that was paid for and is not in the fund, and leaves it out of the pool once it is back", () => {
    const late = gift("s3", "d9", 50_000, "pending");
    const ledger = [...FEES, taken(FIVE[0]!), taken(late)];
    expect(decideSettlement(settling("finished", [FIVE[0]!, late], ledger))).toEqual({ kind: "wait_donations", donations: [held(late)] });
    for (const state of ["pending", "refunded"] as const) {
      const due = decideSettlement(settling("finished", [FIVE[0]!, { ...late, state }], [...ledger, returned(late)]));
      expect(due.kind === "pay" && sum(due.prizes.map((prize) => prize.amount))).toBe(445_000);
    }
  });

  it("does not wait for one whose coins were never taken", () => {
    expect(decideSettlement(settling("finished", [gift("s3", "d9", 50_000, "pending")], FEES)).kind).toBe("pay");
  });

  it.each<[string, readonly SettlementDonation[], readonly CupLedgerRow[], string]>([
    ["is in the fund and not in the ledger", [FIVE[0]!], [], "the cup holds 0 in donations, and the 1 in its fund are 50000"],
    ["is in the fund and was returned", [FIVE[0]!], [taken(FIVE[0]!), returned(FIVE[0]!)], "the cup holds 0 in donations, and the 1 in its fund are 50000"],
    ["is in the ledger and in no row", [], [taken(FIVE[0]!)], "the cup holds 50000 in donations, and the 0 in its fund are 0"],
    ["is in the ledger with another amount", [FIVE[0]!], [{ ...taken(FIVE[0]!), delta: -50_002 }], "the cup holds 50002 in donations, and the 1 in its fund are 50000"],
    ["is in the ledger of another account", [gift("s1", "d1", 50_000)], [taken(FIVE[4]!)], "the cup holds 50000 in donations, and the 1 in its fund are 50000"]
  ])("stops, and pays nothing, when a donation %s", (_what, donations, rows, problem) => {
    expect(decideSettlement(settling("finished", donations, [...FEES, ...rows]))).toEqual({ kind: "stop", problem });
  });
});

describe("decideSettlement of a cancelled cup with donations", () => {
  const all = FIVE.map(taken);

  it("returns the fees, waits until every donation is back, and only then is refunded", () => {
    expect(decideSettlement(settling("cancelled", FIVE, [...FEES, ...all])).kind).toBe("refund");
    expect(decideSettlement(settling("cancelled", FIVE, [...FEES, ...FEES_BACK, ...all]))).toEqual({ kind: "wait_donations", donations: FIVE.map(held) });
    expect(decideSettlement(settling("cancelled", FIVE, [...FEES, ...FEES_BACK, ...all, ...FIVE.slice(1).map(returned)]))).toEqual({ kind: "wait_donations", donations: [held(FIVE[0]!)] });
    expect(decideSettlement(settling("cancelled", FIVE, [...FEES, ...FEES_BACK, ...all, ...FIVE.map(returned)]))).toEqual({ kind: "refunded" });
  });

  it("stops when a donation in the ledger has no row that could return it, or came back as another amount", () => {
    expect(decideSettlement(settling("cancelled", [], [taken(FIVE[0]!)]))).toEqual({ kind: "stop", problem: "the cancelled cup holds a donation that nothing returns" });
    expect(decideSettlement(settling("cancelled", [FIVE[0]!], [taken(FIVE[0]!), { ...returned(FIVE[0]!), delta: 25_000 }]))).toEqual({
      kind: "stop",
      problem: "donations and their refunds of the cancelled cup add up to -25000, not to 0"
    });
  });
});

describe("what the ledger holds", () => {
  it("fees and donations are told apart, though one account gave both", () => {
    const ledger = [...FEES, ...FIVE.map(taken), returned(FIVE[1]!)];
    expect(heldFees(ledger)).toHaveLength(11);
    expect(heldDonations(ledger)).toEqual([FIVE[0]!, ...FIVE.slice(2)].map(held));
  });
});
