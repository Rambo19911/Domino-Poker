import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupModel } from "../../lib/cup/model";
import STARTED_101 from "./live/frames-cup-start.json";
import { FEE, LAST_PAID, LAST_REFUNDED, lastAs, OPENS, patronsOf, START, viewOf } from "./views";

/** The `played` part of the summary the server sent when the cup started: the delta that put it there. */
function playedOf(frames: readonly unknown[]): cup.PlayedCup {
  for (const frame of frames) {
    const delta = frame as { type: string; topic?: string; ops?: { p: unknown[]; v: unknown }[] };
    const op = delta.type === "CUP_DELTA" && delta.topic === "summary" ? delta.ops?.find((each) => each.p[0] === "played") : undefined;
    if (op !== undefined) return op.v as cup.PlayedCup;
  }
  throw new Error("no played cup was recorded");
}

describe("cupModel: everything the cup's screens draw, from one view", () => {
  it("names the cup, its week and its instants", () => {
    const model = cupModel(viewOf());
    expect(model.id).toBe("cup-2026-W51");
    expect(model.week).toBe(51);
    expect(model.startsAt).toBe(START);
    expect(model.checkInOpensAt).toBe(OPENS);
  });

  it("carries the status the shared function gives, not one of its own", () => {
    const view = viewOf({ entry: "registered", now: OPENS });
    const model = cupModel(view);
    expect({ phase: model.phase, player: model.player }).toEqual(cup.cupStatus(view));
  });

  it("shows the pool and the four prizes the server reports, and works out none of them", () => {
    const model = cupModel(viewOf({ entries: 22 }));
    expect(model.prizePool).toBe(640_000);
    expect(model.prizes).toEqual([
      { place: 1, weight: 50, amount: 320_000 },
      { place: 2, weight: 25, amount: 160_000 },
      { place: 3, weight: 15, amount: 96_000 },
      { place: 4, weight: 10, amount: 64_000 }
    ]);
    // Whatever the server says is shown: the client has no arithmetic of its own to disagree with it.
    const told = cupModel({ ...viewOf(), cup: { ...viewOf().cup, prizePool: 999, prizes: [7, 5, 3, 1] } });
    expect(told.prizePool).toBe(999);
    expect(told.prizes.map((prize) => prize.amount)).toEqual([7, 5, 3, 1]);
    expect(told.prizes.map((prize) => prize.weight)).toEqual([50, 25, 15, 10]);
  });

  it("tells what the pool is made of, and the parts always come to the pool", () => {
    const parts = (input: Parameters<typeof viewOf>[0]) => {
      const { prizePool, guarantee, paidIn } = cupModel(viewOf(input));
      expect(guarantee + paidIn.fees + (paidIn.patrons ?? 0)).toBe(prizePool);
      return paidIn;
    };
    expect(parts({ entries: 22 })).toEqual({ fees: 22 * FEE, patrons: null });
    expect(parts({ entries: 22, patrons: patronsOf(1) })).toEqual({ fees: 22 * FEE, patrons: 625_000 });
    expect(parts({ entries: 0, patrons: patronsOf(12) })).toEqual({ fees: 0, patrons: 1_825_000 });
  });

  it("has the patrons with the most, how many there are, and what the viewer gave", () => {
    const cup = cupModel(viewOf({ patrons: patronsOf(12), gave: 50_000 }));
    expect(cup.patrons).toMatchObject({ count: 12 });
    expect(cup.patrons?.top).toHaveLength(5);
    expect(cup.donated).toBe(50_000);
    expect(cupModel(viewOf())).toMatchObject({ patrons: null, donated: null });
  });

  it("takes coins for the prizes only until the cup starts: from a guest too, and from one who has too few", () => {
    const takes = (input: Parameters<typeof viewOf>[0]) => cupModel(viewOf(input)).takesDonations;
    expect(takes({})).toBe(true);
    expect(takes({ guest: true })).toBe(true);
    expect(takes({ balance: 0 })).toBe(true);
    expect(takes({ now: OPENS })).toBe(true);
    expect(takes({ now: START + 1 })).toBe(false);
    expect(takes({ guest: true, now: START + 1 })).toBe(false);
    expect(takes({ state: "cancelled", cancelReason: "below_min_field" })).toBe(false);
  });

  it("asks nobody for coins where the server does not know of donations", () => {
    const view = viewOf();
    const { donate: _donate, ...actions } = view.me!.actions;
    expect(cupModel({ ...view, me: { ...view.me!, actions } } as typeof view).takesDonations).toBe(false);
  });

  it("says why a cancelled cup was cancelled, when it knows the reason", () => {
    expect(cupModel(viewOf()).cancelReason).toBeNull();
    expect(cupModel(viewOf({ state: "cancelled", cancelReason: "below_min_field" })).cancelReason).toBe("below_min_field");
    expect(cupModel(viewOf({ state: "cancelled", cancelReason: "start_missed" })).cancelReason).toBe("start_missed");
    expect(cupModel(viewOf({ state: "cancelled", cancelReason: "server_down" })).cancelReason).toBe("server_down");
    expect(cupModel(viewOf({ state: "cancelled", cancelReason: "admin" })).cancelReason).toBe("admin");
    // A reason a later server may add is not one this client can put into words.
    const later = { ...viewOf({ state: "cancelled" }), cup: { ...viewOf({ state: "cancelled" }).cup, cancelReason: "meteor" } };
    expect(cupModel(later as never).cancelReason).toBeNull();
  });

  it("carries the fee and the guarantee the cup was created with", () => {
    const model = cupModel(viewOf({ entries: 3 }));
    expect(model.prizePool).toBe(260_000);
    expect(model.guarantee).toBe(200_000);
    expect(model.entryFee).toBe(FEE);
  });

  it("counts the checked-in only from the instant check-in opens", () => {
    expect(cupModel(viewOf({ entries: 22, checkedIn: 0, now: OPENS - 1 })).checkedIn).toBeNull();
    expect(cupModel(viewOf({ entries: 22, checkedIn: 5, now: OPENS })).checkedIn).toBe(5);
    expect(cupModel(viewOf({ entries: 22, checkedIn: 20, state: "running", now: START + 1 })).checkedIn).toBe(20);
  });

  it("draws the path for those registered before the start and for the drawn field after it", () => {
    const before = cupModel(viewOf({ entries: 22, checkedIn: 3, now: OPENS }));
    expect(before.field).toBe(22);
    expect(before.stages.map((row) => [row.stage.name, row.stage.players, row.stage.rounds])).toEqual([
      ["heats", 22, 7],
      ["semifinals", 8, 20],
      ["final", 4, 40]
    ]);
    const after = cupModel(viewOf({ entries: 80, checkedIn: 75, state: "running", now: START + 1 }));
    expect(after.field).toBe(75);
    expect(after.stages.map((row) => [row.stage.name, row.stage.players])).toEqual([
      ["heats", 75],
      ["roundOf", 32],
      ["semifinals", 16],
      ["final", 4]
    ]);
  });

  it("draws the path the cup plays once it is drawn: the stages' own rounds and tables, how far each is, and which one runs", () => {
    // `played` as the server sent it for a field of 101, then a short cup's later stages.
    const view = viewOf({ entries: 101, checkedIn: 101, state: "running", now: START + 60_000 });
    const played = { ...playedOf(STARTED_101), cupId: view.cup.id };
    const short = {
      ...played,
      current: 1,
      stages: played.stages.map((stage, index) =>
        index === 0 ? { ...stage, state: "complete" as const, tablesDone: stage.tables } : index === 1 ? { ...stage, state: "running" as const, rounds: 1, startsAt: START + 9_000 } : { ...stage, rounds: 1 }
      )
    };

    const model = cupModel(view, short);

    expect(model.stages.map((row) => [row.stage.name, row.stage.rounds, row.stage.tables, row.progress?.state])).toEqual([
      ["heats", 7, 26, "complete"],
      ["roundOf", 1, 8, "running"],
      ["semifinals", 1, 4, "pending"],
      ["final", 1, 1, "pending"]
    ]);
    expect(model.stages[1]?.minutes).toBeCloseTo(cup.CUP_CONFIG.estimatedRoundMinutes);
    expect(model.stages[0]?.progress).toEqual({ state: "complete", tablesDone: 26, startsAt: played.stages[0]!.startsAt });
    expect(model.current).toBe(1);
    expect(model.stillIn).toBe(played.stillIn);
  });

  it("keeps the plan's path when what is played is another cup's", () => {
    const played = playedOf(STARTED_101);
    const model = cupModel(viewOf({ entries: 22 }), played);
    expect(model.stages.map((row) => [row.stage.players, row.progress])).toEqual([
      [22, null],
      [8, null],
      [4, null]
    ]);
    expect(model.current).toBeNull();
    expect(model.stillIn).toBeNull();
  });

  it("the field is the checked-in one from the start instant on: while it is drawn, played and over", () => {
    const starting = cupModel(viewOf({ state: "check_in", now: START + 1_000, entries: 22, checkedIn: 17 }));
    expect(starting).toMatchObject({ phase: "starting", field: 17 });
    expect(cupModel(viewOf({ state: "finished", now: START + 4 * 3_600_000, entries: 22, checkedIn: 17 })).field).toBe(17);
    expect(cupModel(viewOf({ state: "check_in", now: START - 1_000, entries: 22, checkedIn: 17 })).field).toBe(22);
  });

  it("no player is missing once enough have come", () => {
    expect(cupModel(viewOf({ entries: 9 })).missingPlayers).toBe(0);
    expect(cupModel(viewOf({ entries: 22 })).missingPlayers).toBe(0);
  });

  it("draws the path of the smallest field that plays while fewer have come, and says how many are missing", () => {
    const model = cupModel(viewOf({ entries: 4 }));
    expect(model.field).toBe(4);
    expect(model.missingPlayers).toBe(cup.CUP_CONFIG.minField - 4);
    expect(model.stages[0]?.stage.players).toBe(cup.CUP_CONFIG.minField);
    expect(cupModel(viewOf({ entries: cup.CUP_CONFIG.minField })).missingPlayers).toBe(0);
  });

  it("estimates a stage's length from its rounds and the one shared number", () => {
    const [heats, semifinals, final] = cupModel(viewOf({ entries: 22 })).stages;
    expect(heats?.minutes).toBeCloseTo(7 * cup.CUP_CONFIG.estimatedRoundMinutes);
    expect(semifinals?.minutes).toBeCloseTo(20 * cup.CUP_CONFIG.estimatedRoundMinutes);
    expect(final?.minutes).toBeCloseTo(40 * cup.CUP_CONFIG.estimatedRoundMinutes);
  });

  it("estimates the whole cup for a finalist: every stage and the wait before each", () => {
    const model = cupModel(viewOf({ entries: 22 }));
    expect(model.finalistMinutes).toBeCloseTo((7 + 20 + 40) * cup.CUP_CONFIG.estimatedRoundMinutes + 3);
  });

  it("knows the balance and what registering leaves of it; a guest has neither", () => {
    const account = cupModel(viewOf({ balance: 61_240 }));
    expect(account.balance).toBe(61_240);
    expect(account.balanceAfterFee).toBe(41_240);
    const guest = cupModel(viewOf({ guest: true }));
    expect(guest.balance).toBeNull();
    expect(guest.balanceAfterFee).toBeNull();
  });

  it("holds the name frozen by the shared rule: still in a running cup, and not for a guest", () => {
    expect(cupModel(viewOf({ state: "running", now: START, entry: "playing" })).nameFrozen).toBe(true);
    expect(cupModel(viewOf({ state: "running", now: START, entry: "finalist" })).nameFrozen).toBe(true);
    expect(cupModel(viewOf({ state: "running", now: START, entry: "eliminated" })).nameFrozen).toBe(false);
    expect(cupModel(viewOf({ state: "check_in", now: OPENS, entry: "checked_in" })).nameFrozen).toBe(false);
    expect(cupModel(viewOf({ state: "running", now: START })).nameFrozen).toBe(false);
    expect(cupModel(viewOf({ state: "running", now: START, guest: true })).nameFrozen).toBe(false);
  });

  it("has no last cup while the server tells of none", () => {
    expect(cupModel(viewOf()).lastCup).toBeNull();
  });

  it("tells the last cup that was paid: its week, its field, its pool and the four places as the server tells them", () => {
    expect(cupModel(viewOf({ guest: true, last: LAST_PAID })).lastCup).toEqual({
      outcome: "paid",
      week: 50,
      startsAt: START - 7 * 24 * 60 * 60_000,
      fieldSize: 17,
      prizePool: 560_000,
      places: LAST_PAID.places,
      mine: null
    });
  });

  it("tells what the paid cup meant to the account: a place and a prize, the stage it went out in, or a missed check-in", () => {
    const mine = (myLast: cup.AccountInCup | undefined) => {
      const last = cupModel(viewOf({ last: LAST_PAID, ...(myLast === undefined ? {} : { myLast }) })).lastCup;
      return last?.outcome === "paid" ? last.mine : "not a paid cup";
    };
    expect(mine(undefined)).toBeNull();
    expect(mine(lastAs.finalist(3, 84_000))).toEqual({ kind: "finalist", place: 3, prize: 84_000 });
    // The stage is the one that cup's own field of 17 had: heats, then semifinals, then the final.
    expect(mine(lastAs.eliminated(0))).toMatchObject({ kind: "eliminated", stage: { name: "heats", players: 17 } });
    expect(mine(lastAs.eliminated(1))).toMatchObject({ kind: "eliminated", stage: { name: "semifinals" } });
    expect(mine(lastAs.noShow)).toEqual({ kind: "no_show" });
  });

  it("tells the last cup that was cancelled: why, how many had checked in, and the fee that came back to the account", () => {
    expect(cupModel(viewOf({ last: LAST_REFUNDED, myLast: lastAs.refunded })).lastCup).toEqual({
      outcome: "cancelled",
      week: 50,
      startsAt: START - 7 * 24 * 60 * 60_000,
      fieldSize: 5,
      reason: "below_min_field",
      refund: 20_000
    });
    expect(cupModel(viewOf({ last: LAST_REFUNDED })).lastCup).toMatchObject({ outcome: "cancelled", refund: null });
    expect(cupModel(viewOf({ guest: true, last: LAST_REFUNDED })).lastCup).toMatchObject({ outcome: "cancelled", refund: null });
  });

  it("drops a word about the account that does not fit the cup's outcome, or that it does not know", () => {
    const withMine = (last: cup.OverCup, mine: unknown) => {
      const view = viewOf({ last });
      return cupModel({ ...view, me: { ...view.me, last: mine } } as never).lastCup;
    };
    expect(withMine(LAST_PAID, { kind: "refunded", amount: 20_000 })).toMatchObject({ outcome: "paid", mine: null });
    expect(withMine(LAST_PAID, { kind: "promoted" })).toMatchObject({ outcome: "paid", mine: null });
    expect(withMine(LAST_REFUNDED, { kind: "finalist", place: 1, prize: 5 })).toMatchObject({ outcome: "cancelled", refund: null });
  });

  it("gives the same model for the same cup whatever the instant of asking, inside one phase", () => {
    const early = cupModel(viewOf({ now: OPENS - 60_000 }));
    const late = cupModel(viewOf({ now: OPENS - 1 }));
    expect(late).toEqual(early);
  });
});
