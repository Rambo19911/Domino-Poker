import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { newCup } from "../../src/cup/lifecycle.js";
import { cupView } from "../../src/cup/view.js";

const START = Date.parse("2026-12-19T18:00:00Z");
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
        localStart: "2026-12-19T20:00",
        timeZone: "Europe/Riga",
        startsAt: START,
        checkInOpensAt: OPENS,
        state: "registration",
        entryFee: 20_000,
        guarantee: 200_000,
        entries: 12,
        checkedIn: 3,
        prizePool: 440_000,
        seedCommitment: null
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
        checkIn: { allowed: false, reason: "CUP_CHECK_IN_NOT_OPEN" }
      }
    });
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
        checkIn: { allowed: false, reason: "CUP_CHECK_IN_CLOSED" }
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
