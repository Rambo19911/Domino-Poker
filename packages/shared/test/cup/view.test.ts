import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { newCup } from "../../src/cup/lifecycle.js";
import { cupView } from "../../src/cup/view.js";

const START = Date.parse("2026-12-19T18:00:00Z");
const OPENS = START - CUP_CONFIG.checkInWindowMs;
const WEDNESDAY = Date.parse("2026-12-16T12:00:00Z");
const CUP = newCup(WEDNESDAY);

describe("cupView: what the lobby is told about the current cup", () => {
  it("without a cup there is only the server's time", () => {
    expect(cupView({ cup: undefined, field: { entries: 0, checkedIn: 0 }, now: 5 })).toEqual({ now: 5, cup: null });
  });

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
    expect(view.cup?.prizePool).toBe(1_900);
  });

  it("shows the seed commitment once the cup has one, and nothing else of the row", () => {
    const view = cupView({
      cup: { ...CUP, state: "check_in", rev: 1, seedCommitment: "ab".repeat(32) },
      field: { entries: 9, checkedIn: 9 },
      now: OPENS
    });
    expect(view.cup?.seedCommitment).toBe("ab".repeat(32));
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

  it("without a cup an account sees no entry and no actions", () => {
    const view = cupView({
      cup: undefined,
      field: { entries: 0, checkedIn: 0 },
      now: 5,
      account: { entry: undefined, balance: 700 }
    });
    expect(view).toEqual({ now: 5, cup: null });
  });
});
