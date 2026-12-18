import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { type Cup, type CupState, CUP_STATES, doors, dueTransition, newCup } from "../../src/cup/lifecycle.js";

const at = (iso: string): number => {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) throw new Error(`bad test instant ${iso}`);
  return instant;
};

/** Saturday 2026-12-19 20:00 in Riga. */
const START = at("2026-12-19T18:00:00Z");
const OPENS = START - CUP_CONFIG.checkInWindowMs;
const WEDNESDAY = at("2026-12-16T12:00:00Z");

function cupIn(state: CupState, changes: Partial<Cup> = {}): Cup {
  return { ...newCup(WEDNESDAY), state, ...changes };
}

describe("newCup", () => {
  it("is the cup of the next start, open for registration, with the config's money", () => {
    expect(newCup(WEDNESDAY)).toEqual({
      id: "cup-2026-W51",
      game: "poker",
      localStart: "2026-12-19T20:00",
      timeZone: "Europe/Riga",
      startsAt: START,
      state: "registration",
      rev: 0,
      entryFee: CUP_CONFIG.entryFee,
      guarantee: CUP_CONFIG.guarantee,
      seedCommitment: null
    });
  });

  it("is next week's cup from the instant this week's cup starts", () => {
    expect(newCup(START - 1).id).toBe("cup-2026-W51");
    expect(newCup(START).id).toBe("cup-2026-W52");
    expect(newCup(START).localStart).toBe("2026-12-26T20:00");
  });

  it("writes the wall clock with two digits for every part", () => {
    // Saturday 2027-01-02 belongs to ISO week 53 of 2026.
    const cup = newCup(at("2026-12-28T00:00:00Z"));
    expect(cup.localStart).toBe("2027-01-02T20:00");
    expect(cup.id).toBe("cup-2026-W53");
  });
});

describe("doors: what a cup lets accounts do at an instant", () => {
  it("registration until check-in opens, then check-in until the start, then closed", () => {
    const cup = cupIn("registration");
    expect(doors(cup, WEDNESDAY)).toBe("registration");
    expect(doors(cup, OPENS - 1)).toBe("registration");
    // The clock decides, even while the row still says registration.
    expect(doors(cup, OPENS)).toBe("check_in");
    expect(doors(cup, START - 1)).toBe("check_in");
    expect(doors(cup, START)).toBe("closed");
  });

  it("a cup already in check-in stays in check-in until the start", () => {
    const cup = cupIn("check_in");
    expect(doors(cup, OPENS)).toBe("check_in");
    expect(doors(cup, START - 1)).toBe("check_in");
    expect(doors(cup, START)).toBe("closed");
    expect(doors(cup, START + 1)).toBe("closed");
    // Check-in never reopens registration, whatever the clock says.
    expect(doors(cup, OPENS - 1)).toBe("check_in");
  });

  it("every later state is closed, at any time", () => {
    const later = CUP_STATES.filter((state) => state !== "registration" && state !== "check_in");
    expect(later).toEqual(["running", "finished", "paid", "cancelled", "refunded"]);
    for (const state of later) {
      expect(doors(cupIn(state), WEDNESDAY), state).toBe("closed");
      expect(doors(cupIn(state), OPENS), state).toBe("closed");
    }
  });
});

describe("dueTransition", () => {
  it("with no cup for the next start: create it", () => {
    expect(dueTransition(undefined, WEDNESDAY)).toEqual({ kind: "create", cup: newCup(WEDNESDAY) });
  });

  it("opens check-in 15 minutes before the start, not a millisecond earlier", () => {
    const cup = cupIn("registration", { rev: 4 });
    expect(dueTransition(cup, WEDNESDAY)).toEqual({ kind: "none" });
    expect(dueTransition(cup, OPENS - 1)).toEqual({ kind: "none" });
    expect(dueTransition(cup, OPENS)).toEqual({ kind: "open_check_in", cupId: "cup-2026-W51", rev: 4 });
  });

  it("still opens check-in when the wake comes late, even after the start", () => {
    const cup = cupIn("registration");
    expect(dueTransition(cup, START + 60_000)).toEqual({ kind: "open_check_in", cupId: cup.id, rev: 0 });
  });

  it("starts a cup in check-in at its start instant, not a millisecond earlier, and however late the wake comes", () => {
    const cup = cupIn("check_in", { rev: 1 });
    expect(dueTransition(cup, OPENS)).toEqual({ kind: "none" });
    expect(dueTransition(cup, START - 1)).toEqual({ kind: "none" });
    expect(dueTransition(cup, START)).toEqual({ kind: "start", cupId: "cup-2026-W51", rev: 1 });
    expect(dueTransition(cup, START + CUP_CONFIG.startGraceMs + 1)).toEqual({ kind: "start", cupId: "cup-2026-W51", rev: 1 });
  });

  it("does not start a cup whose check-in has not been opened yet: check-in is opened first", () => {
    expect(dueTransition(cupIn("registration"), START).kind).toBe("open_check_in");
  });

  it("ends the stage of a running cup when every one of its tables is complete, and not before", () => {
    const cup = cupIn("running", { rev: 7 });
    expect(dueTransition(cup, START + 1, { index: 2, tables: 4, complete: 0 })).toEqual({ kind: "none" });
    expect(dueTransition(cup, START + 1, { index: 2, tables: 4, complete: 3 })).toEqual({ kind: "none" });
    expect(dueTransition(cup, START + 1, { index: 2, tables: 4, complete: 4 })).toEqual({ kind: "end_stage", cupId: "cup-2026-W51", rev: 7, stage: 2 });
    expect(dueTransition(cup, START + 1, { index: 0, tables: 1, complete: 1 })).toEqual({ kind: "end_stage", cupId: "cup-2026-W51", rev: 7, stage: 0 });
  });

  it("has nothing for a running cup whose stage it is not told", () => {
    expect(dueTransition(cupIn("running"), START + 1)).toEqual({ kind: "none" });
  });

  it("has nothing for a cup that is over or waits for its money, whatever it is told of a stage", () => {
    for (const state of ["finished", "paid", "cancelled", "refunded"] as const) {
      expect(dueTransition(cupIn(state), START + 1), state).toEqual({ kind: "none" });
      expect(dueTransition(cupIn(state), START + 1, { index: 1, tables: 1, complete: 1 }), state).toEqual({ kind: "none" });
    }
    // A stage is a running cup's: a cup in check-in is started, never moved a stage on.
    expect(dueTransition(cupIn("check_in"), START - 1, { index: 0, tables: 1, complete: 1 })).toEqual({ kind: "none" });
  });
});
