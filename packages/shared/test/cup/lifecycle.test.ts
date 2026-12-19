import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { type Cup, type CupState, CANCEL_REASONS, CUP_STATES, doors, dueCreation, dueTransition, isOver, newCup, upcomingCup } from "../../src/cup/lifecycle.js";

const at = (iso: string): number => {
  const instant = Date.parse(iso);
  if (Number.isNaN(instant)) throw new Error(`bad test instant ${iso}`);
  return instant;
};

/** Saturday 2026-12-19 10:00 in Riga. */
const START = at("2026-12-19T08:00:00Z");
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
      localStart: "2026-12-19T10:00",
      timeZone: "Europe/Riga",
      startsAt: START,
      state: "registration",
      rev: 0,
      entryFee: CUP_CONFIG.entryFee,
      guarantee: CUP_CONFIG.guarantee,
      seedCommitment: null,
      cancelReason: null
    });
  });

  it("is next week's cup from the instant this week's cup starts", () => {
    expect(newCup(START - 1).id).toBe("cup-2026-W51");
    expect(newCup(START).id).toBe("cup-2026-W52");
    expect(newCup(START).localStart).toBe("2026-12-26T10:00");
  });

  it("writes the wall clock with two digits for every part", () => {
    // Saturday 2027-01-02 belongs to ISO week 53 of 2026.
    const cup = newCup(at("2026-12-28T00:00:00Z"));
    expect(cup.localStart).toBe("2027-01-02T10:00");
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

  it("starts a cup in check-in at its start instant, not a millisecond earlier, and up to the end of its grace", () => {
    const cup = cupIn("check_in", { rev: 1 });
    expect(dueTransition(cup, OPENS)).toEqual({ kind: "none" });
    expect(dueTransition(cup, START - 1)).toEqual({ kind: "none" });
    expect(dueTransition(cup, START)).toEqual({ kind: "start", cupId: "cup-2026-W51", rev: 1 });
    expect(dueTransition(cup, START + CUP_CONFIG.startGraceMs)).toEqual({ kind: "start", cupId: "cup-2026-W51", rev: 1 });
  });

  it("cancels a cup whose start was missed by more than its grace (the server was down): every fee goes back", () => {
    const cup = cupIn("check_in", { rev: 1 });
    expect(dueTransition(cup, START + CUP_CONFIG.startGraceMs + 1)).toEqual({ kind: "cancel", cupId: "cup-2026-W51", rev: 1, reason: "start_missed" });
  });

  it("cancels a running cup that nobody could conduct for too long, and only a running one", () => {
    const stage = { index: 1, tables: 2, complete: 2 };
    expect(dueTransition(cupIn("running", { rev: 5 }), START + 1, stage, "too_long")).toEqual({ kind: "cancel", cupId: "cup-2026-W51", rev: 5, reason: "server_down" });
    expect(dueTransition(cupIn("running", { rev: 5 }), START + 1, undefined, "too_long")).toEqual({ kind: "cancel", cupId: "cup-2026-W51", rev: 5, reason: "server_down" });
    // A pause the cup lives through changes nothing.
    expect(dueTransition(cupIn("running", { rev: 5 }), START + 1, stage, "paused").kind).toBe("end_stage");
    expect(dueTransition(cupIn("running", { rev: 5 }), START + 1, stage, "none").kind).toBe("end_stage");
    // A cup that is not running is not played: being down did nothing to it.
    expect(dueTransition(cupIn("finished", { rev: 9 }), START + 1, undefined, "too_long").kind).toBe("pay");
    expect(dueTransition(cupIn("check_in", { rev: 1 }), START, undefined, "too_long").kind).toBe("start");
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

  it("pays a finished cup and refunds a cancelled one, at once and whatever it is told of a stage", () => {
    const stage = { index: 1, tables: 1, complete: 1 };
    expect(dueTransition(cupIn("finished", { rev: 9 }), START + 1)).toEqual({ kind: "pay", cupId: "cup-2026-W51", rev: 9 });
    expect(dueTransition(cupIn("finished", { rev: 9 }), START + 1, stage)).toEqual({ kind: "pay", cupId: "cup-2026-W51", rev: 9 });
    expect(dueTransition(cupIn("cancelled", { rev: 3 }), START + 1)).toEqual({ kind: "refund", cupId: "cup-2026-W51", rev: 3 });
    expect(dueTransition(cupIn("cancelled", { rev: 3 }), START + 1, stage)).toEqual({ kind: "refund", cupId: "cup-2026-W51", rev: 3 });
    // A cup cancelled before its start, whenever that was, is refunded just the same.
    expect(dueTransition(cupIn("cancelled", { rev: 0 }), WEDNESDAY)).toEqual({ kind: "refund", cupId: "cup-2026-W51", rev: 0 });
  });

  it("has nothing for a cup that is over, whatever it is told of a stage", () => {
    for (const state of ["paid", "refunded"] as const) {
      expect(dueTransition(cupIn(state), START + 1), state).toEqual({ kind: "none" });
      expect(dueTransition(cupIn(state), START + 1, { index: 1, tables: 1, complete: 1 }), state).toEqual({ kind: "none" });
    }
    // A stage is a running cup's: a cup in check-in is started, never moved a stage on.
    expect(dueTransition(cupIn("check_in"), START - 1, { index: 0, tables: 1, complete: 1 })).toEqual({ kind: "none" });
  });
});

describe("isOver", () => {
  it("a cup is over once it is paid or refunded, and in no other state", () => {
    expect(CUP_STATES.filter((state) => isOver(cupIn(state)))).toEqual(["paid", "refunded"]);
  });
});

describe("the reasons a cup is cancelled for", () => {
  it("are the ones the database may hold", () => {
    expect(CANCEL_REASONS).toEqual(["below_min_field", "start_missed", "server_down"]);
  });
});

describe("dueCreation: T1", () => {
  const week = (id: string, state: CupState): Cup => cupIn(state, { id });

  it("with no cup for the next start: create it", () => {
    expect(dueCreation(WEDNESDAY, [])).toEqual({ kind: "create", cup: newCup(WEDNESDAY) });
    expect(dueCreation(START, [week("cup-2026-W51", "check_in")])).toEqual({ kind: "create", cup: newCup(START) });
  });

  it.each<CupState>(["registration", "check_in", "running", "finished", "cancelled"])("the cup of the next start is there and %s: nothing is due", (state) => {
    expect(dueCreation(WEDNESDAY, [week("cup-2026-W51", state)])).toEqual({ kind: "none" });
  });

  it.each<CupState>(["paid", "refunded"])("the cup of the next start is %s already: the cup of the week after it is created, once", (state) => {
    const over = week("cup-2026-W51", state);
    expect(dueCreation(WEDNESDAY, [over])).toEqual({ kind: "create", cup: newCup(START) });
    expect(dueCreation(WEDNESDAY, [over, week("cup-2026-W52", "registration")])).toEqual({ kind: "none" });
    expect(dueCreation(WEDNESDAY, [over, week("cup-2026-W52", "paid")])).toMatchObject({ kind: "create", cup: { id: "cup-2026-W53" } });
  });
});

describe("upcomingCup: the cup T1 creates", () => {
  it("is the cup of the next start when no cup of that week is over", () => {
    expect(upcomingCup(WEDNESDAY, [])).toEqual(newCup(WEDNESDAY));
    expect(upcomingCup(START, [])).toEqual(newCup(START));
    // A week that is long past is nobody's next start.
    expect(upcomingCup(WEDNESDAY, ["cup-2026-W50", "cup-2026-W49"])).toEqual(newCup(WEDNESDAY));
  });

  it("is next week's cup when this week's was played early and is over already", () => {
    const next = upcomingCup(WEDNESDAY, ["cup-2026-W51"]);
    expect(next).toEqual(newCup(START));
    expect(next).toMatchObject({ id: "cup-2026-W52", localStart: "2026-12-26T10:00", state: "registration", rev: 0 });
  });

  it("passes over every week whose cup is over, into the next year if it must", () => {
    expect(upcomingCup(WEDNESDAY, ["cup-2026-W52", "cup-2026-W51"]).id).toBe("cup-2026-W53");
    expect(upcomingCup(WEDNESDAY, ["cup-2026-W51", "cup-2026-W52", "cup-2026-W53"])).toMatchObject({ id: "cup-2027-W01", localStart: "2027-01-09T10:00" });
    // A gap is not passed over: the first week that is free is taken.
    expect(upcomingCup(WEDNESDAY, ["cup-2026-W51", "cup-2026-W53"]).id).toBe("cup-2026-W52");
  });
});
