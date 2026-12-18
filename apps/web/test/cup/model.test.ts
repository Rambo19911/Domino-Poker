import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cupModel } from "../../lib/cup/model";
import { FEE, OPENS, START, viewOf } from "./views";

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

  it("shows the pool the server reports and splits it by the shared weights, the rest to the winner", () => {
    const model = cupModel(viewOf({ entries: 22 }));
    expect(model.prizePool).toBe(640_000);
    expect(model.prizes).toEqual([
      { place: 1, weight: 50, amount: 320_000 },
      { place: 2, weight: 25, amount: 160_000 },
      { place: 3, weight: 15, amount: 96_000 },
      { place: 4, weight: 10, amount: 64_000 }
    ]);
    const odd = cupModel({ ...viewOf(), cup: { ...viewOf().cup, prizePool: 200_001 } });
    expect(odd.prizes.map((prize) => prize.amount)).toEqual([100_001, 50_000, 30_000, 20_000]);
    expect(odd.prizes.reduce((sum, prize) => sum + prize.amount, 0)).toBe(200_001);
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

  it("has a place for the outcome of the last cup, empty while the server sends none", () => {
    expect(cupModel(viewOf()).lastCup).toBeNull();
  });

  it("gives the same model for the same cup whatever the instant of asking, inside one phase", () => {
    const early = cupModel(viewOf({ now: OPENS - 60_000 }));
    const late = cupModel(viewOf({ now: OPENS - 1 }));
    expect(late).toEqual(early);
  });
});
