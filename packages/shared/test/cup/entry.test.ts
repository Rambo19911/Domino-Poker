import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import {
  type Entry,
  type EntryState,
  ENTRY_STATES,
  FEE_HELD_STATES,
  actionsFor,
  decideCheckIn,
  decideRegister,
  decideWithdraw,
  entryRepair,
  isIn,
  nameFrozen,
  visibleEntry
} from "../../src/cup/entry.js";
import { CUP_STATES, type Cup, type CupState, newCup } from "../../src/cup/lifecycle.js";

const START = Date.parse("2026-12-19T08:00:00Z");
const OPENS = START - CUP_CONFIG.checkInWindowMs;
const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
const FEE = CUP_CONFIG.entryFee;

const cupIn = (state: CupState): Cup => ({ ...newCup(WEDNESDAY), state });
const REGISTRATION = cupIn("registration");
const CHECK_IN = cupIn("check_in");
const entry = (state: EntryState, attempt = 1): Entry => ({ state, attempt });
/** Every cup state after check-in. */
const LATER: readonly CupState[] = ["running", "finished", "paid", "cancelled", "refunded"];
const OPEN_FOR_ENTRIES = ["registration", "check_in"];

describe("decideRegister", () => {
  const rich = { balance: FEE, now: WEDNESDAY };

  it("a first registration pays the cup's fee as attempt 1", () => {
    expect(decideRegister({ cup: REGISTRATION, entry: undefined, ...rich })).toEqual({
      kind: "pay",
      attempt: 1,
      fee: FEE,
      cupStates: OPEN_FOR_ENTRIES
    });
  });

  it("takes the fee of the cup row, not of today's config", () => {
    const cheap = { ...REGISTRATION, entryFee: 700 };
    expect(decideRegister({ cup: cheap, entry: undefined, balance: 700, now: WEDNESDAY })).toMatchObject({
      kind: "pay",
      fee: 700
    });
    expect(decideRegister({ cup: cheap, entry: undefined, balance: 699, now: WEDNESDAY })).toEqual({
      kind: "refuse",
      reason: "CUP_INSUFFICIENT_COINS"
    });
  });

  it("needs the whole fee: one coin short is refused", () => {
    expect(decideRegister({ cup: REGISTRATION, entry: undefined, balance: FEE - 1, now: WEDNESDAY })).toEqual({
      kind: "refuse",
      reason: "CUP_INSUFFICIENT_COINS"
    });
    expect(decideRegister({ cup: REGISTRATION, entry: undefined, balance: FEE, now: WEDNESDAY }).kind).toBe("pay");
  });

  it("an attempt that was opened but never completed is paid under the same number", () => {
    expect(decideRegister({ cup: REGISTRATION, entry: entry("pending", 3), ...rich })).toMatchObject({
      kind: "pay",
      attempt: 3
    });
  });

  it("after a withdrawal the next registration is a new attempt", () => {
    expect(decideRegister({ cup: REGISTRATION, entry: entry("withdrawn", 1), ...rich })).toMatchObject({
      kind: "pay",
      attempt: 2
    });
    expect(decideRegister({ cup: REGISTRATION, entry: entry("withdrawn", 4), ...rich })).toMatchObject({
      kind: "pay",
      attempt: 5
    });
  });

  it("an account that is in the cup pays nothing more, even with no coins left", () => {
    for (const state of ["registered", "checked_in"] as const) {
      expect(decideRegister({ cup: REGISTRATION, entry: entry(state), balance: 0, now: WEDNESDAY }), state).toEqual({
        kind: "noop",
        reason: "CUP_ALREADY_REGISTERED"
      });
    }
  });

  it("stays open through the check-in window and closes at the start", () => {
    expect(decideRegister({ cup: CHECK_IN, entry: undefined, balance: FEE, now: START - 1 }).kind).toBe("pay");
    for (const cup of [REGISTRATION, CHECK_IN]) {
      expect(decideRegister({ cup, entry: undefined, balance: FEE, now: START })).toEqual({
        kind: "refuse",
        reason: "CUP_REGISTRATION_CLOSED"
      });
    }
  });

  it("an entry that went past the start cannot be registered again", () => {
    for (const state of ["no_show", "playing", "eliminated", "finalist"] as const) {
      expect(decideRegister({ cup: CHECK_IN, entry: entry(state), balance: FEE, now: OPENS }), state).toEqual({
        kind: "refuse",
        reason: "CUP_REGISTRATION_CLOSED"
      });
    }
  });

  it("is closed in every later state, whoever asks", () => {
    for (const state of LATER) {
      for (const who of [undefined, entry("registered"), entry("withdrawn")]) {
        expect(decideRegister({ cup: cupIn(state), entry: who, ...rich }), state).toEqual({
          kind: "refuse",
          reason: "CUP_REGISTRATION_CLOSED"
        });
      }
    }
  });
});

describe("decideWithdraw", () => {
  it("moves a registered entry to withdrawn, only while the cup row says registration", () => {
    expect(decideWithdraw({ cup: REGISTRATION, entry: entry("registered", 2), now: WEDNESDAY })).toEqual({
      kind: "move",
      attempt: 2,
      from: "registered",
      to: "withdrawn",
      cupStates: ["registration"]
    });
  });

  it("at the instant check-in opens the withdrawal is refused; a millisecond earlier it is allowed", () => {
    expect(decideWithdraw({ cup: REGISTRATION, entry: entry("registered"), now: OPENS - 1 }).kind).toBe("move");
    expect(decideWithdraw({ cup: REGISTRATION, entry: entry("registered"), now: OPENS })).toEqual({
      kind: "refuse",
      reason: "CUP_WITHDRAW_CLOSED"
    });
  });

  it("is refused once the cup row is in check-in, whatever the clock says", () => {
    expect(decideWithdraw({ cup: CHECK_IN, entry: entry("registered"), now: OPENS - 1 })).toEqual({
      kind: "refuse",
      reason: "CUP_WITHDRAW_CLOSED"
    });
  });

  it("is refused for a checked-in entry and in every later state", () => {
    expect(decideWithdraw({ cup: CHECK_IN, entry: entry("checked_in"), now: OPENS })).toEqual({
      kind: "refuse",
      reason: "CUP_WITHDRAW_CLOSED"
    });
    expect(decideWithdraw({ cup: REGISTRATION, entry: entry("checked_in"), now: WEDNESDAY })).toEqual({
      kind: "refuse",
      reason: "CUP_WITHDRAW_CLOSED"
    });
    for (const state of LATER) {
      expect(decideWithdraw({ cup: cupIn(state), entry: entry("registered"), now: WEDNESDAY }), state).toEqual({
        kind: "refuse",
        reason: "CUP_WITHDRAW_CLOSED"
      });
    }
  });

  it("an account that never got in has nothing to withdraw", () => {
    for (const who of [undefined, entry("pending")]) {
      expect(decideWithdraw({ cup: REGISTRATION, entry: who, now: WEDNESDAY })).toEqual({
        kind: "refuse",
        reason: "CUP_NOT_REGISTERED"
      });
    }
  });

  it("withdrawing twice changes nothing the second time, also after check-in opened", () => {
    for (const [cup, now] of [
      [REGISTRATION, WEDNESDAY],
      [CHECK_IN, OPENS]
    ] as const) {
      expect(decideWithdraw({ cup, entry: entry("withdrawn"), now })).toEqual({
        kind: "noop",
        reason: "CUP_NOT_REGISTERED"
      });
    }
  });
});

describe("decideCheckIn", () => {
  it("confirms a registered entry inside the window", () => {
    expect(decideCheckIn({ cup: CHECK_IN, entry: entry("registered", 2), now: OPENS })).toEqual({
      kind: "move",
      attempt: 2,
      from: "registered",
      to: "checked_in",
      cupStates: OPEN_FOR_ENTRIES
    });
    expect(decideCheckIn({ cup: CHECK_IN, entry: entry("registered"), now: START - 1 }).kind).toBe("move");
  });

  it("is not open before the window", () => {
    expect(decideCheckIn({ cup: REGISTRATION, entry: entry("registered"), now: OPENS - 1 })).toEqual({
      kind: "refuse",
      reason: "CUP_CHECK_IN_NOT_OPEN"
    });
  });

  it("is open by the clock even if the cup row has not moved yet", () => {
    expect(decideCheckIn({ cup: REGISTRATION, entry: entry("registered"), now: OPENS }).kind).toBe("move");
  });

  it("closes at the start", () => {
    expect(decideCheckIn({ cup: CHECK_IN, entry: entry("registered"), now: START })).toEqual({
      kind: "refuse",
      reason: "CUP_CHECK_IN_CLOSED"
    });
    for (const state of LATER) {
      expect(decideCheckIn({ cup: cupIn(state), entry: entry("registered"), now: OPENS }), state).toEqual({
        kind: "refuse",
        reason: "CUP_CHECK_IN_CLOSED"
      });
    }
  });

  it("a second tap changes nothing", () => {
    expect(decideCheckIn({ cup: CHECK_IN, entry: entry("checked_in"), now: OPENS })).toEqual({
      kind: "noop",
      reason: "CUP_ALREADY_CHECKED_IN"
    });
  });

  it("needs a registration first", () => {
    for (const who of [undefined, entry("pending"), entry("withdrawn")]) {
      expect(decideCheckIn({ cup: CHECK_IN, entry: who, now: OPENS })).toEqual({
        kind: "refuse",
        reason: "CUP_NOT_REGISTERED"
      });
    }
  });

  it("entries past the start can no longer check in", () => {
    for (const state of ["no_show", "playing", "eliminated", "finalist"] as const) {
      expect(decideCheckIn({ cup: CHECK_IN, entry: entry(state), now: OPENS }), state).toEqual({
        kind: "refuse",
        reason: "CUP_CHECK_IN_CLOSED"
      });
    }
  });
});

describe("actionsFor: what the lobby shows an account", () => {
  const ask = (cup: Cup, who: Entry | undefined, balance: number, now: number) =>
    actionsFor({ cup, entry: who, balance, now });

  it("a new account with enough coins may only register", () => {
    expect(ask(REGISTRATION, undefined, FEE, WEDNESDAY)).toEqual({
      register: { allowed: true },
      withdraw: { allowed: false, reason: "CUP_NOT_REGISTERED" },
      checkIn: { allowed: false, reason: "CUP_NOT_REGISTERED" }
    });
  });

  it("says that coins are missing", () => {
    expect(ask(REGISTRATION, undefined, FEE - 1, WEDNESDAY).register).toEqual({
      allowed: false,
      reason: "CUP_INSUFFICIENT_COINS"
    });
  });

  it("a registered account may withdraw until check-in opens, then only check in", () => {
    expect(ask(REGISTRATION, entry("registered"), 0, OPENS - 1)).toEqual({
      register: { allowed: false, reason: "CUP_ALREADY_REGISTERED" },
      withdraw: { allowed: true },
      checkIn: { allowed: false, reason: "CUP_CHECK_IN_NOT_OPEN" }
    });
    expect(ask(CHECK_IN, entry("registered"), 0, OPENS)).toEqual({
      register: { allowed: false, reason: "CUP_ALREADY_REGISTERED" },
      withdraw: { allowed: false, reason: "CUP_WITHDRAW_CLOSED" },
      checkIn: { allowed: true }
    });
  });

  it("a checked-in account has nothing left to do", () => {
    expect(ask(CHECK_IN, entry("checked_in"), 0, OPENS)).toEqual({
      register: { allowed: false, reason: "CUP_ALREADY_REGISTERED" },
      withdraw: { allowed: false, reason: "CUP_WITHDRAW_CLOSED" },
      checkIn: { allowed: false, reason: "CUP_ALREADY_CHECKED_IN" }
    });
  });

  it("from the start on nobody can do anything", () => {
    expect(ask(CHECK_IN, entry("registered"), FEE, START)).toEqual({
      register: { allowed: false, reason: "CUP_REGISTRATION_CLOSED" },
      withdraw: { allowed: false, reason: "CUP_WITHDRAW_CLOSED" },
      checkIn: { allowed: false, reason: "CUP_CHECK_IN_CLOSED" }
    });
  });
});

describe("entryRepair: finishing what a crash left half done", () => {
  const paid = (at: number) => ({ at, amount: FEE, refunded: false });

  it("an opened attempt whose fee was taken becomes an entry", () => {
    expect(entryRepair({ cup: REGISTRATION, entry: entry("pending", 2), payment: paid(WEDNESDAY) })).toEqual({
      kind: "move",
      attempt: 2,
      from: "pending",
      to: "registered",
      cupStates: OPEN_FOR_ENTRIES
    });
  });

  it("a fee taken inside the check-in window is checked in at once; one millisecond earlier is not", () => {
    expect(entryRepair({ cup: CHECK_IN, entry: entry("pending"), payment: paid(OPENS) })).toMatchObject({
      to: "checked_in"
    });
    expect(entryRepair({ cup: CHECK_IN, entry: entry("pending"), payment: paid(OPENS - 1) })).toMatchObject({
      to: "registered"
    });
  });

  it("the time the fee was taken decides, not the state the cup row is in when the repair runs", () => {
    expect(entryRepair({ cup: CHECK_IN, entry: entry("pending"), payment: paid(WEDNESDAY) })).toMatchObject({
      to: "registered"
    });
    expect(entryRepair({ cup: REGISTRATION, entry: entry("pending"), payment: paid(OPENS) })).toMatchObject({
      to: "checked_in"
    });
  });

  it("an opened attempt nobody paid for needs nothing", () => {
    expect(entryRepair({ cup: REGISTRATION, entry: entry("pending"), payment: undefined })).toEqual({ kind: "none" });
  });

  it("a withdrawn entry whose fee is still held gets exactly the amount that was taken", () => {
    expect(
      entryRepair({
        cup: REGISTRATION,
        entry: entry("withdrawn", 3),
        payment: { at: WEDNESDAY, amount: 12_345, refunded: false }
      })
    ).toEqual({ kind: "refund", attempt: 3, amount: 12_345 });
  });

  it("the refund of a withdrawal does not depend on the cup's state", () => {
    for (const state of ["check_in", ...LATER] as const) {
      expect(entryRepair({ cup: cupIn(state), entry: entry("withdrawn"), payment: paid(WEDNESDAY) }), state).toEqual({
        kind: "refund",
        attempt: 1,
        amount: FEE
      });
    }
  });

  it("a withdrawn entry that was refunded, or never paid, needs nothing", () => {
    const refunded = { at: WEDNESDAY, amount: FEE, refunded: true };
    expect(entryRepair({ cup: REGISTRATION, entry: entry("withdrawn"), payment: refunded })).toEqual({ kind: "none" });
    expect(entryRepair({ cup: REGISTRATION, entry: entry("withdrawn"), payment: undefined })).toEqual({ kind: "none" });
  });

  it("once the cup is past check-in a paid attempt is too late: it is withdrawn, so the fee goes back", () => {
    for (const state of LATER) {
      expect(entryRepair({ cup: cupIn(state), entry: entry("pending", 2), payment: paid(WEDNESDAY) }), state).toEqual({
        kind: "move",
        attempt: 2,
        from: "pending",
        to: "withdrawn",
        cupStates: LATER
      });
    }
  });

  it("an attempt nobody paid for is left alone in a cup that is past check-in too", () => {
    expect(entryRepair({ cup: cupIn("running"), entry: entry("pending"), payment: undefined })).toEqual({
      kind: "none"
    });
  });

  it("entries in every other state need nothing, and no entry needs nothing", () => {
    const settled = ENTRY_STATES.filter((state) => state !== "pending" && state !== "withdrawn");
    expect(settled).toEqual(["registered", "checked_in", "no_show", "playing", "eliminated", "finalist"]);
    for (const state of settled) {
      expect(entryRepair({ cup: REGISTRATION, entry: entry(state), payment: paid(WEDNESDAY) }), state).toEqual({
        kind: "none"
      });
    }
    expect(entryRepair({ cup: REGISTRATION, entry: undefined, payment: undefined })).toEqual({ kind: "none" });
  });
});

describe("isIn and visibleEntry", () => {
  it("only registered and checked-in entries hold a place and a fee", () => {
    expect(ENTRY_STATES.filter((state) => isIn(entry(state)))).toEqual(["registered", "checked_in"]);
    expect(isIn(undefined)).toBe(false);
  });

  it("the cup holds the fee of every entry, before the start and after it, but not of an attempt that was only opened or was withdrawn", () => {
    expect(FEE_HELD_STATES).toEqual(["registered", "checked_in", "no_show", "playing", "eliminated", "finalist"]);
    expect(ENTRY_STATES.filter((state) => !FEE_HELD_STATES.includes(state))).toEqual(["pending", "withdrawn"]);
  });

  it("an attempt that was only opened is not shown as an entry", () => {
    expect(visibleEntry(undefined)).toBeNull();
    expect(visibleEntry(entry("pending"))).toBeNull();
    expect(visibleEntry(entry("withdrawn", 2))).toEqual({ state: "withdrawn", attempt: 2 });
    expect(visibleEntry(entry("checked_in"))).toEqual({ state: "checked_in", attempt: 1 });
  });
});

describe("nameFrozen", () => {
  it("freezes the name only while the cup runs and the account is still in it", () => {
    const frozen = CUP_STATES.flatMap((cupState) => ENTRY_STATES.filter((entryState) => nameFrozen(cupState, entryState)).map((entryState) => `${cupState}/${entryState}`));
    expect(frozen).toEqual(["running/playing", "running/finalist"]);
  });
});
