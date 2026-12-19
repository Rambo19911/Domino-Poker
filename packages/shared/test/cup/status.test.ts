import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import type { Entry, EntryState } from "../../src/cup/entry.js";
import { newCup, type Cup, type CupState } from "../../src/cup/lifecycle.js";
import { cupStatus, stageAt } from "../../src/cup/status.js";
import { cupView, type CupStanding, type CupView } from "../../src/cup/view.js";

const START = Date.parse("2026-12-19T08:00:00Z");
const OPENS = START - CUP_CONFIG.checkInWindowMs;
const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
const CUP = newCup(WEDNESDAY);
const FEE = CUP_CONFIG.entryFee;

function view(input: {
  readonly state?: CupState;
  readonly now?: number;
  readonly entry?: EntryState;
  readonly balance?: number;
  readonly standing?: CupStanding;
  readonly guest?: boolean;
  readonly field?: number;
}): CupView {
  const cup: Cup = { ...CUP, state: input.state ?? "registration" };
  const field = input.field ?? 22;
  const entry: Entry | undefined = input.entry === undefined ? undefined : { attempt: 1, state: input.entry };
  return cupView({
    cup,
    field: { entries: field, checkedIn: field },
    now: input.now ?? WEDNESDAY,
    ...(input.guest === true
      ? {}
      : { account: { entry, balance: input.balance ?? 50_000, standing: input.standing } })
  });
}

describe("cupStatus: the phase a cup is in", () => {
  it("is registration until the instant check-in opens, whatever the row says", () => {
    expect(cupStatus(view({ now: OPENS - 1 })).phase).toBe("registration");
    expect(cupStatus(view({ now: OPENS })).phase).toBe("check_in");
  });

  it("is check-in once the row says so, and until the start instant", () => {
    expect(cupStatus(view({ state: "check_in", now: OPENS - 1 })).phase).toBe("check_in");
    expect(cupStatus(view({ state: "check_in", now: START - 1 })).phase).toBe("check_in");
  });

  it("is starting from the start instant on, while the row has not been started yet", () => {
    expect(cupStatus(view({ state: "check_in", now: START })).phase).toBe("starting");
    expect(cupStatus(view({ state: "registration", now: START + 5_000 })).phase).toBe("starting");
  });

  it("follows the row once the cup has started", () => {
    expect(cupStatus(view({ state: "running", now: START + 1 })).phase).toBe("running");
    expect(cupStatus(view({ state: "finished", now: START + 1 })).phase).toBe("finished");
    expect(cupStatus(view({ state: "paid", now: START + 1 })).phase).toBe("finished");
    expect(cupStatus(view({ state: "cancelled", now: START + 1 })).phase).toBe("cancelled");
    expect(cupStatus(view({ state: "refunded", now: START + 1 })).phase).toBe("cancelled");
  });
});

describe("cupStatus: what happens to the one who looks", () => {
  it("a guest is a guest, and is told whether a place can still be had", () => {
    expect(cupStatus(view({ guest: true })).player).toEqual({ code: "guest", entriesOpen: true });
    expect(cupStatus(view({ guest: true, now: START - 1 })).player).toEqual({ code: "guest", entriesOpen: true });
    expect(cupStatus(view({ guest: true, now: START })).player).toEqual({ code: "guest", entriesOpen: false });
    expect(cupStatus(view({ guest: true, state: "running", now: START + 1 })).player).toEqual({
      code: "guest",
      entriesOpen: false
    });
  });

  it("an account without an entry may register while the fee is covered", () => {
    expect(cupStatus(view({ balance: FEE })).player).toEqual({
      code: "not_registered",
      register: { allowed: true, checkedInAtOnce: false }
    });
  });

  it("a registration inside the check-in window is checked in at once", () => {
    expect(cupStatus(view({ now: OPENS })).player).toEqual({
      code: "not_registered",
      register: { allowed: true, checkedInAtOnce: true }
    });
  });

  it("says how many coins are missing when the balance does not cover the fee", () => {
    expect(cupStatus(view({ balance: FEE - 1 })).player).toEqual({
      code: "not_registered",
      register: { allowed: false, reason: "CUP_INSUFFICIENT_COINS", missingCoins: 1 }
    });
    expect(cupStatus(view({ balance: 5_000 })).player).toEqual({
      code: "not_registered",
      register: { allowed: false, reason: "CUP_INSUFFICIENT_COINS", missingCoins: FEE - 5_000 }
    });
  });

  it("an account that withdrew stands where one without an entry stands", () => {
    expect(cupStatus(view({ entry: "withdrawn" })).player).toEqual({
      code: "not_registered",
      register: { allowed: true, checkedInAtOnce: false }
    });
  });

  it("names the refusal once registration is closed, rich or poor", () => {
    const closed = { code: "not_registered", register: { allowed: false, reason: "CUP_REGISTRATION_CLOSED" } };
    expect(cupStatus(view({ now: START })).player).toEqual(closed);
    expect(cupStatus(view({ state: "running", now: START + 1, balance: 0 })).player).toEqual(closed);
    expect(cupStatus(view({ state: "finished", now: START + 1 })).player).toEqual(closed);
  });

  it("a registered account waits for check-in and may withdraw until it opens", () => {
    expect(cupStatus(view({ entry: "registered", now: OPENS - 1 })).player).toEqual({
      code: "registered",
      checkInOpensAt: OPENS,
      canWithdraw: true
    });
  });

  it("whether a registered account may still withdraw is the view's word, not a guess", () => {
    const told = view({ entry: "registered", now: OPENS - 1 });
    const closed: CupView = {
      ...told,
      me: { ...told.me!, actions: { ...told.me!.actions, withdraw: { allowed: false, reason: "CUP_WITHDRAW_CLOSED" } } }
    };
    expect(cupStatus(closed).player).toMatchObject({ code: "registered", canWithdraw: false });
  });

  it("check-in is open from its instant to the start, and the start is the deadline", () => {
    const open = { code: "check_in_open", deadline: START };
    expect(cupStatus(view({ entry: "registered", now: OPENS })).player).toEqual(open);
    expect(cupStatus(view({ entry: "registered", state: "check_in", now: START - 1 })).player).toEqual(open);
  });

  it("a registered account that let the start pass did not show up", () => {
    expect(cupStatus(view({ entry: "registered", state: "check_in", now: START })).player).toEqual({ code: "no_show" });
    expect(cupStatus(view({ entry: "registered", state: "running", now: START + 1 })).player).toEqual({
      code: "no_show"
    });
    expect(cupStatus(view({ entry: "no_show", state: "running", now: START + 1 })).player).toEqual({
      code: "no_show"
    });
  });

  it("a checked-in account waits for the start", () => {
    expect(cupStatus(view({ entry: "checked_in", state: "check_in", now: OPENS })).player).toEqual({
      code: "checked_in",
      startsAt: START
    });
  });

  it("a seated account plays at its table, in the stage the plan of the drawn field names", () => {
    const status = cupStatus(
      view({
        entry: "playing",
        state: "running",
        now: START + 1,
        field: 22,
        standing: { kind: "playing", stage: 1, tableNo: 2 }
      })
    );
    expect(status.player).toMatchObject({
      code: "playing",
      tableNo: 2,
      stage: { index: 1, name: "semifinals", players: 8, rounds: 20 }
    });
  });

  it("a stage the plan does not have is read as its last one, never as nothing", () => {
    const status = cupStatus(
      view({
        entry: "playing",
        state: "running",
        now: START + 1,
        field: 9,
        standing: { kind: "playing", stage: 7, tableNo: 1 }
      })
    );
    expect(status.player).toMatchObject({ code: "playing", stage: { name: "final" } });
  });

  it("an account in the cup that has no table at this instant awaits one", () => {
    expect(cupStatus(view({ entry: "playing", state: "running", now: START + 1 })).player).toEqual({
      code: "awaiting_table"
    });
  });

  it("an entry that plays is at a table only while its standing says at which", () => {
    const status = cupStatus(view({ entry: "playing", state: "running", now: START + 1, standing: { kind: "eliminated", stage: 0 } }));
    expect(status.player).toEqual({ code: "awaiting_table" });
  });

  it("an account that went out knows the stage it went out in", () => {
    const status = cupStatus(
      view({
        entry: "eliminated",
        state: "running",
        now: START + 1,
        field: 22,
        standing: { kind: "eliminated", stage: 0 }
      })
    );
    expect(status.player).toMatchObject({ code: "eliminated", stage: { index: 0, name: "heats", players: 22 } });
    expect(cupStatus(view({ entry: "eliminated", state: "running", now: START + 1 })).player).toEqual({
      code: "eliminated",
      stage: null
    });
  });

  it("a finalist knows the place", () => {
    expect(
      cupStatus(
        view({ entry: "finalist", state: "finished", now: START + 1, standing: { kind: "finalist", place: 3 } })
      ).player
    ).toEqual({ code: "finalist", place: 3 });
    expect(cupStatus(view({ entry: "finalist", state: "finished", now: START + 1 })).player).toEqual({
      code: "finalist",
      place: null
    });
  });

  it("in a cancelled cup an account is told whether a fee of its own comes back", () => {
    const cancelled = (entry?: EntryState) =>
      cupStatus(view({ state: "cancelled", now: START + 1, ...(entry === undefined ? {} : { entry }) })).player;
    expect(cancelled("checked_in")).toEqual({ code: "cancelled", feeHeld: true });
    expect(cancelled("registered")).toEqual({ code: "cancelled", feeHeld: true });
    expect(cancelled("no_show")).toEqual({ code: "cancelled", feeHeld: true });
    expect(cancelled("withdrawn")).toEqual({ code: "cancelled", feeHeld: false });
    expect(cancelled()).toEqual({ code: "cancelled", feeHeld: false });
    expect(cupStatus(view({ state: "refunded", now: START + 1, entry: "checked_in" })).player).toEqual({
      code: "cancelled",
      feeHeld: true
    });
    expect(cupStatus(view({ guest: true, state: "cancelled", now: START + 1 })).player).toEqual({
      code: "guest",
      entriesOpen: false
    });
  });
});

describe("stageAt: the stage an index names in the plan of a field", () => {
  it("is the stage of that field's plan", () => {
    expect(stageAt(22, 0)).toMatchObject({ index: 0, name: "heats", players: 22, rounds: 7 });
    expect(stageAt(22, 2)).toMatchObject({ name: "final", players: 4 });
    expect(stageAt(9, 1)).toMatchObject({ name: "final" });
  });

  it("reads an index past the plan as the last stage, never as nothing", () => {
    expect(stageAt(22, 7)).toMatchObject({ index: 2, name: "final" });
  });
});
