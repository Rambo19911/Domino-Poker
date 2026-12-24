import { describe, expect, it } from "vitest";

import { planEffects } from "../../src/classic/classicPlan.js";
import { ANNA, BEN, CARL, FEE, OWNER, ROOM_ID, Scene } from "./roomScene.js";

/**
 * The room's effects as the shell carries them out. Most are carried out as
 * they are; the steps of one match that must land in the books together are
 * one: a match begins with its bank, ends with its settlement, or is cancelled.
 */

const MATCH = `${ROOM_ID}:m1`;
const none = (): readonly string[] => [];

describe("the shell's plan of a room's effects", () => {
  it("keeps every effect that stands alone, in order", () => {
    const scene = Scene.waiting().seat(ANNA, 1).leave(ANNA);

    expect(planEffects(scene.effects, undefined, none)).toEqual(scene.effects);
  });

  it("a match begins with its bank: the pot and the fees of the humans at the table", () => {
    const countdown = Scene.countdown().after(10_000).timer();

    const plan = planEffects(countdown.effects, undefined, none);

    const entries = [0, 1, 2, 3].map((seat) => `${ROOM_ID}:e${seat}:s${seat}`);
    expect(plan.filter((action) => action.kind === "begin")).toEqual([
      {
        kind: "begin",
        matchId: MATCH,
        rules: "classic",
        target: 100,
        pot: 4 * FEE,
        entryIds: entries,
        players: [OWNER, ANNA, BEN, CARL].map((player) => ({ kind: "human", playerId: player.id, registered: true }))
      }
    ]);
    expect(plan.map((action) => action.kind)).not.toContain("bank");
    expect(plan.map((action) => action.kind)).not.toContain("startMatch");
  });

  it("a match in a free room begins with no bank", () => {
    const scene = Scene.countdown(0).after(10_000).timer();

    const begin = planEffects(scene.effects, undefined, none).find((action) => action.kind === "begin");

    expect(begin).toMatchObject({ pot: 0, entryIds: [] });
  });

  it("a match that ends is settled first, in one step: who paid into the bank, who left it, the prizes and what burns", () => {
    const scene = Scene.playing().leave(CARL).disconnect(BEN).end([1, 0, 2, 3]);
    const entries = [0, 1, 2, 3].map((seat) => `${ROOM_ID}:e${seat}:s${seat}`);

    const plan = planEffects(scene.effects, MATCH, () => entries);

    expect(plan[0]).toEqual({
      kind: "settle",
      settlement: {
        matchId: MATCH,
        paid: [entries[0], entries[1], entries[2]],
        forfeited: [entries[3]],
        payouts: [
          { ref: `${MATCH}:1`, userId: ANNA.id, amount: 140 },
          { ref: `${MATCH}:0`, userId: OWNER.id, amount: 60 }
        ],
        burned: 0
      }
    });
    expect(plan.map((action) => action.kind).filter((kind) => ["settleBank", "payout", "burn", "settle"].includes(kind))).toEqual(["settle"]);
  });

  it("a free match that ends is settled too, with nothing to pay", () => {
    const scene = Scene.playing(0).end([0, 1, 2, 3]);

    expect(planEffects(scene.effects, MATCH, none)[0]).toEqual({ kind: "settle", settlement: { matchId: MATCH, paid: [], forfeited: [], payouts: [], burned: 0 } });
  });

  it("a match with nobody left at the end burns its whole bank", () => {
    const scene = Scene.playing().leave(ANNA).leave(BEN).leave(CARL).leave(OWNER).end([0, 1, 2, 3]);
    const entries = [0, 1, 2, 3].map((seat) => `${ROOM_ID}:e${seat}:s${seat}`);

    expect(planEffects(scene.effects, MATCH, () => entries)[0]).toEqual({
      kind: "settle",
      settlement: { matchId: MATCH, paid: [], forfeited: entries, payouts: [], burned: 4 * FEE }
    });
  });

  it("a cancelled match: the refunds stay refunds; the leavers' fees are forfeited and burn", () => {
    const scene = Scene.playing().leave(CARL).close("admin");
    const entries = [0, 1, 2, 3].map((seat) => `${ROOM_ID}:e${seat}:s${seat}`);

    const plan = planEffects(scene.effects, undefined, () => entries);

    expect(plan.filter((action) => action.kind === "cancel")).toEqual([{ kind: "cancel", cancel: { matchId: MATCH, forfeited: [entries[3]], burned: FEE } }]);
    expect(plan.filter((action) => action.kind === "refund").map((action) => "entryId" in action && action.entryId)).toEqual(entries.slice(0, 3));
    expect(plan.map((action) => action.kind)).not.toContain("burn");
  });
});
