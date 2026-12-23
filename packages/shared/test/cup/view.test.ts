import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { donationAmount } from "../../src/cup/donation.js";
import { newCup } from "../../src/cup/lifecycle.js";
import { cupView, type AccountInCup, type OverCup } from "../../src/cup/view.js";
import { keyOf } from "./keys.js";

const START = Date.parse("2026-12-19T08:00:00Z");
const OPENS = START - CUP_CONFIG.checkInWindowMs;
const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
const CUP = newCup(WEDNESDAY);

describe("cupView: what the lobby is told about the current cup", () => {
  it("shows the cup, its field and the pool that field would play for", () => {
    expect(cupView({ cup: CUP, field: { entries: 12, checkedIn: 3 }, now: WEDNESDAY })).toEqual({
      now: WEDNESDAY,
      cup: {
        id: "cup-2026-W51",
        game: "poker",
        localStart: "2026-12-19T10:00",
        timeZone: "Europe/Riga",
        startsAt: START,
        checkInOpensAt: OPENS,
        state: "registration",
        entryFee: 20_000,
        guarantee: 200_000,
        entries: 12,
        checkedIn: 3,
        prizePool: 440_000,
        prizes: [220_000, 110_000, 66_000, 44_000],
        seedCommitment: null,
        cancelReason: null
      }
    });
  });

  it("builds the pool from the cup's own fee and guarantee", () => {
    const view = cupView({
      cup: { ...CUP, entryFee: 100, guarantee: 1_000 },
      field: { entries: 9, checkedIn: 0 },
      now: WEDNESDAY
    });
    expect(view.cup.prizePool).toBe(1_900);
    // The same split the payout makes, of that pool: nothing is left for a client to work out.
    expect(view.cup.prizes).toEqual([950, 475, 285, 190]);
  });

  it("says why a cancelled cup was cancelled, and says nothing of a seed", () => {
    const view = cupView({
      cup: { ...CUP, state: "cancelled", seedCommitment: "ab".repeat(32), cancelReason: "below_min_field" },
      field: { entries: 8, checkedIn: 6 },
      now: START + 1
    });
    expect(view.cup).toMatchObject({ state: "cancelled", cancelReason: "below_min_field", seedCommitment: "ab".repeat(32) });
    expect(JSON.stringify(view)).not.toContain("seed\":");
    expect("last" in view).toBe(false);
  });

  it("shows the seed commitment once the cup has one, and nothing else of the row", () => {
    const view = cupView({
      cup: { ...CUP, state: "check_in", rev: 1, seedCommitment: "ab".repeat(32) },
      field: { entries: 9, checkedIn: 9 },
      now: OPENS
    });
    expect(view.cup.seedCommitment).toBe("ab".repeat(32));
    expect(view.cup).not.toHaveProperty("rev");
    expect(view.cup).not.toHaveProperty("seed");
    expect("me" in view).toBe(false);
  });

  it("adds the account's own entry, balance and allowed actions", () => {
    const view = cupView({
      cup: CUP,
      field: { entries: 1, checkedIn: 0 },
      now: WEDNESDAY,
      account: { entry: { state: "registered", attempt: 2 }, balance: 700 }
    });
    expect(view.me).toEqual({
      entry: { state: "registered", attempt: 2 },
      balance: 700,
      actions: {
        register: { allowed: false, reason: "CUP_ALREADY_REGISTERED" },
        withdraw: { allowed: true },
        checkIn: { allowed: false, reason: "CUP_CHECK_IN_NOT_OPEN" },
        donate: { allowed: false, reason: "CUP_INSUFFICIENT_COINS" }
      }
    });
  });

  it("tells what was donated in all, and to an account what it gave itself; of a cup without donations it says neither", () => {
    const field = { entries: 1, checkedIn: 0 };
    const account = { entry: undefined, balance: 700 };
    const given = cupView({ cup: CUP, field: { ...field, donated: donationAmount(300_000) }, now: WEDNESDAY, account: { ...account, donated: donationAmount(50_000) } });
    expect(given.cup).toMatchObject({ donated: 300_000, prizePool: 370_000 });
    expect(given.me).toMatchObject({ donated: 50_000 });

    const others = cupView({ cup: CUP, field: { ...field, donated: donationAmount(300_000) }, now: WEDNESDAY, account });
    expect(others.cup.donated).toBe(300_000);
    expect("donated" in others.me!).toBe(false);

    const none = cupView({ cup: CUP, field, now: WEDNESDAY, account });
    expect(["donated" in none.cup, "donated" in none.me!]).toEqual([false, false]);
  });

  it.each<[string, import("../../src/cup/view.js").CupStanding]>([
    ["the table it plays at", { kind: "playing", stage: 1, tableNo: 3 }],
    ["the stage it went out in", { kind: "eliminated", stage: 0 }],
    ["its place in the final", { kind: "finalist", place: 2 }]
  ])("tells an account that was drawn %s", (_what, standing) => {
    const view = cupView({
      cup: { ...CUP, state: "running" },
      field: { entries: 9, checkedIn: 9 },
      now: START + 1,
      account: { entry: { state: "playing", attempt: 1 }, balance: 0, standing }
    });
    expect(view.me?.standing).toEqual(standing);
    expect(view.cup.state).toBe("running");
  });

  it("says nothing of a standing for an account that has none, and nothing of it to anyone else", () => {
    const account = { entry: { state: "no_show", attempt: 1 }, balance: 0, standing: undefined } as const;
    const view = cupView({ cup: { ...CUP, state: "running" }, field: { entries: 9, checkedIn: 9 }, now: START + 1, account });
    expect(view.me).toEqual({
      entry: { state: "no_show", attempt: 1 },
      balance: 0,
      actions: {
        register: { allowed: false, reason: "CUP_REGISTRATION_CLOSED" },
        withdraw: { allowed: false, reason: "CUP_WITHDRAW_CLOSED" },
        checkIn: { allowed: false, reason: "CUP_CHECK_IN_CLOSED" },
        donate: { allowed: false, reason: "CUP_DONATIONS_CLOSED" }
      }
    });
    expect("standing" in view.me!).toBe(false);
    expect(cupView({ cup: CUP, field: { entries: 9, checkedIn: 9 }, now: START + 1 })).not.toHaveProperty("me");
  });

  it("an attempt that was only opened is shown as no entry, and the account may still register", () => {
    const view = cupView({
      cup: CUP,
      field: { entries: 0, checkedIn: 0 },
      now: WEDNESDAY,
      account: { entry: { state: "pending", attempt: 1 }, balance: CUP_CONFIG.entryFee }
    });
    expect(view.me?.entry).toBeNull();
    expect(view.me?.actions.register).toEqual({ allowed: true });
  });
});

const SEED = "5e".repeat(32);
const COMMITMENT = "c0".repeat(32);
const OVER = { id: "cup-2026-W50", localStart: "2026-12-12T10:00", timeZone: "Europe/Riga", startsAt: START - 7 * 24 * 60 * 60 * 1000, entryFee: 20_000, guarantee: 200_000 };
const PLACES = [
  { place: 1, publicKey: keyOf("Anna"), name: "Anna", prize: 210_000 },
  { place: 2, publicKey: keyOf("Bruno"), name: "Bruno", prize: 105_000 },
  { place: 3, publicKey: keyOf("Cilla"), name: "Cilla", prize: 63_000 },
  { place: 4, publicKey: keyOf("Dag"), name: "Dag", prize: 42_000 }
];
const PAID: OverCup = { ...OVER, state: "paid", field: { entries: 11, checkedIn: 9 }, seedCommitment: COMMITMENT, seed: SEED, places: PLACES };
const REFUNDED: OverCup = { ...OVER, state: "refunded", field: { entries: 8, checkedIn: 6 }, seedCommitment: COMMITMENT, seed: SEED, cancelReason: "below_min_field" };
const NOW_FIELD = { field: { entries: 0, checkedIn: 0 }, now: WEDNESDAY };
const fee = (refunded: boolean, amount = 20_000) => ({ at: WEDNESDAY, amount, refunded });

describe("cupView: the cup that was settled last", () => {
  it("a paid cup: its field, its pool, the four places with their prizes, and the seed beside its commitment", () => {
    const view = cupView({ cup: CUP, ...NOW_FIELD, last: PAID });
    expect(view.last).toEqual({
      id: "cup-2026-W50",
      localStart: "2026-12-12T10:00",
      timeZone: "Europe/Riga",
      startsAt: OVER.startsAt,
      state: "paid",
      fieldSize: 9,
      prizePool: 420_000,
      places: PLACES,
      seedCommitment: COMMITMENT,
      seed: SEED
    });
    // The cup that is current is told as before, and holds no seed.
    expect(view.cup).toEqual(cupView({ cup: CUP, ...NOW_FIELD }).cup);
    expect(view.cup).not.toHaveProperty("seed");
  });

  it("the pool of a paid cup is built from that cup's own fee and guarantee, and from everyone who paid", () => {
    const view = cupView({ cup: CUP, ...NOW_FIELD, last: { ...PAID, entryFee: 100, guarantee: 1_000, field: { entries: 12, checkedIn: 9 } } });
    expect(view.last).toMatchObject({ prizePool: 2_200, fieldSize: 9 });
  });

  it("a refunded cup: why it was cancelled, how many had come, and its seed; no pool and no places", () => {
    const view = cupView({ cup: CUP, ...NOW_FIELD, last: REFUNDED });
    expect(view.last).toEqual({
      id: "cup-2026-W50",
      localStart: "2026-12-12T10:00",
      timeZone: "Europe/Riga",
      startsAt: OVER.startsAt,
      state: "refunded",
      fieldSize: 6,
      cancelReason: "below_min_field",
      seedCommitment: COMMITMENT,
      seed: SEED
    });
  });

  it("a cup that was cancelled before it had a seed has none to show", () => {
    const view = cupView({ cup: CUP, ...NOW_FIELD, last: { ...REFUNDED, seedCommitment: null, seed: null } });
    expect(view.last).toMatchObject({ state: "refunded", seedCommitment: null, seed: null });
  });

  it("says nothing of a last cup while there is none", () => {
    expect("last" in cupView({ cup: CUP, ...NOW_FIELD })).toBe(false);
    expect("last" in cupView({ cup: CUP, ...NOW_FIELD, last: undefined })).toBe(false);
  });
});

describe("cupView: what the last cup meant to the account", () => {
  const mine = (last: OverCup, rows: AccountInCup | undefined) =>
    cupView({ cup: CUP, ...NOW_FIELD, last, account: { entry: undefined, balance: 500, last: rows } }).me;

  it("a finalist of a paid cup: the place and the prize that was paid", () => {
    const me = mine(PAID, { entry: { state: "finalist", attempt: 1 }, payment: fee(false), standing: { kind: "finalist", place: 2 }, prize: 105_000 });
    expect(me?.last).toEqual({ kind: "finalist", place: 2, prize: 105_000 });
    // Of the cup that is current it has no entry yet.
    expect(me).toMatchObject({ entry: null, balance: 500, actions: { register: { allowed: false, reason: "CUP_INSUFFICIENT_COINS" } } });
    expect("standing" in me!).toBe(false);
  });

  it("someone who went out of a paid cup: the stage; someone who did not check in: that the fee stayed in the pool", () => {
    expect(mine(PAID, { entry: { state: "eliminated", attempt: 1 }, payment: fee(false), standing: { kind: "eliminated", stage: 1 }, prize: undefined })?.last).toEqual({
      kind: "eliminated",
      stage: 1
    });
    expect(mine(PAID, { entry: { state: "no_show", attempt: 2 }, payment: fee(false), standing: undefined, prize: undefined })?.last).toEqual({ kind: "no_show" });
  });

  it.each(["checked_in", "no_show", "registered", "playing", "eliminated", "finalist"] as const)("an entry (%s) of a refunded cup: the fee that came back", (state) => {
    const standing = state === "finalist" ? ({ kind: "finalist", place: 1 } as const) : state === "eliminated" ? ({ kind: "eliminated", stage: 0 } as const) : undefined;
    expect(mine(REFUNDED, { entry: { state, attempt: 1 }, payment: fee(true, 700), standing, prize: undefined })?.last).toEqual({ kind: "refunded", amount: 700 });
  });

  it("says nothing to an account the last cup did not concern", () => {
    for (const last of [PAID, REFUNDED]) {
      expect("last" in mine(last, { entry: undefined, payment: undefined, standing: undefined, prize: undefined })!).toBe(false);
      // It withdrew in time: its fee came back then, not because of how the cup ended.
      expect("last" in mine(last, { entry: { state: "withdrawn", attempt: 1 }, payment: fee(true), standing: undefined, prize: undefined })!).toBe(false);
      expect("last" in mine(last, { entry: { state: "pending", attempt: 1 }, payment: undefined, standing: undefined, prize: undefined })!).toBe(false);
      expect("last" in mine(last, undefined)!).toBe(false);
    }
  });

  it("never says a fee came back that the ledger does not show as returned, nor a prize that was not written", () => {
    expect("last" in mine(REFUNDED, { entry: { state: "checked_in", attempt: 1 }, payment: fee(false), standing: undefined, prize: undefined })!).toBe(false);
    expect("last" in mine(REFUNDED, { entry: { state: "checked_in", attempt: 1 }, payment: undefined, standing: undefined, prize: undefined })!).toBe(false);
    expect("last" in mine(PAID, { entry: { state: "finalist", attempt: 1 }, payment: fee(false), standing: { kind: "finalist", place: 1 }, prize: undefined })!).toBe(false);
  });

  it("says nothing of an account's last cup when there is no last cup, and nothing to someone who is not signed in", () => {
    const rows = { entry: { state: "no_show", attempt: 1 }, payment: fee(false), standing: undefined, prize: undefined } as const;
    const view = cupView({ cup: CUP, ...NOW_FIELD, account: { entry: undefined, balance: 0, last: rows } });
    expect("last" in view.me!).toBe(false);
    expect(cupView({ cup: CUP, ...NOW_FIELD, last: PAID })).not.toHaveProperty("me");
  });

  it("an account's standing in the current cup and what the last cup meant to it are told side by side", () => {
    const view = cupView({
      cup: { ...CUP, state: "finished" },
      field: { entries: 11, checkedIn: 9 },
      now: START + 1,
      last: REFUNDED,
      account: {
        entry: { state: "finalist", attempt: 1 },
        balance: 0,
        standing: { kind: "finalist", place: 3 },
        last: { entry: { state: "no_show", attempt: 1 }, payment: fee(true), standing: undefined, prize: undefined }
      }
    });
    // Between the end of the final and the payout: the place, and beside it what each place gets.
    expect(view.me).toMatchObject({ standing: { kind: "finalist", place: 3 }, last: { kind: "refunded", amount: 20_000 } });
    expect(view.cup.prizes[2]).toBe(63_000);
  });
});
