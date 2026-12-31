import { describe, expect, it } from "vitest";

import type { Seat } from "../../src/classic/room.js";
import { ANNA, BEN, CARL, DORA, FEE, OWNER, ROOM_ID, Scene, T0 } from "./roomScene.js";

/** Design 05, the `PLAYING` column of the state × event table; 07 "Izmaksa", K3–K5, K10, K11. */

const MATCH = `${ROOM_ID}:m1`;
const START = T0 + 10_000;
const POT = 4 * FEE;

function entries(scene: Scene): readonly string[] {
  return ([0, 1, 2, 3] as const).map((seat) => scene.entryAt(seat));
}

const payout = (seat: Seat, userId: string, amount: number) => ({ kind: "payout", matchId: MATCH, ref: `${MATCH}:${seat}`, userId, amount });

describe("PLAYING × a human sits / the owner adds or removes a bot (—)", () => {
  it("each is refused", () => {
    const scene = Scene.playing().sit(DORA, 1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "wrong_state" }]);
    scene.addBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    scene.removeBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
  });
});

describe("PLAYING × a participant leaves (J9)", () => {
  it("the fee is lost (it stays in the pot) and a bot takes the seat at once", () => {
    const scene = Scene.playing();
    const anna = scene.entryAt(1);
    scene.leave(ANNA);
    expect(scene.seatKinds()).toEqual(["human", "leaverBot", "human", "human"]);
    expect(scene.room).toMatchObject({ state: "PLAYING", pot: POT });
    expect(scene.effects).toEqual([
      { kind: "forfeit", matchId: MATCH, entryId: anna },
      { kind: "botTakesOver", matchId: MATCH, seat: 1 },
      { kind: "changed" }
    ]);
  });

  it("a leaver is gone: leaving again, or reconnecting, finds no seat", () => {
    const scene = Scene.playing().leave(ANNA).leave(ANNA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "not_seated" }]);
    const before = scene.room;
    scene.reconnect(ANNA).disconnect(ANNA);
    expect(scene.room).toBe(before);
  });

  it("free room: a bot takes the seat, no money", () => {
    const scene = Scene.playing(0).leave(ANNA);
    expect(scene.effects).toEqual([{ kind: "botTakesOver", matchId: MATCH, seat: 1 }, { kind: "changed" }]);
  });

  it("J11: the leaver's bot seat is free after the match; the leaver gets nothing", () => {
    const scene = Scene.playing().leave(ANNA).end([1, 0, 2, 3]);
    expect(scene.seatKinds()).toEqual(["seated", "free", "seated", "seated"]);
    expect(scene.effects.filter((effect) => effect.kind === "payout")).toEqual([payout(0, OWNER.id, 140), payout(2, BEN.id, 60)]);
  });
});

describe("PLAYING × a participant disconnects (J15, K3)", () => {
  it("autopilot plays the seat, which stays theirs", () => {
    const scene = Scene.playing().disconnect(BEN);
    expect(scene.room.state === "PLAYING" && scene.room.seats[2]).toMatchObject({ kind: "human", player: BEN, connected: false });
    expect(scene.effects).toEqual([{ kind: "autopilot", matchId: MATCH, seat: 2, on: true }, { kind: "changed" }]);
    scene.disconnect(BEN);
    expect(scene.effects).toEqual([]);
  });

  it("back before the end: they play themselves and keep their right to the prize", () => {
    const scene = Scene.playing().disconnect(BEN).reconnect(BEN);
    expect(scene.effects).toEqual([{ kind: "autopilot", matchId: MATCH, seat: 2, on: false }, { kind: "changed" }]);
    scene.reconnect(BEN);
    expect(scene.effects).toEqual([]);
    scene.end([2, 0, 1, 3]);
    expect(scene.effects).toContainEqual(payout(2, BEN.id, 140));
  });

  it("still away at the end: not eligible, the fee stays in the pot, the seat is free afterwards", () => {
    const scene = Scene.playing().disconnect(BEN).end([2, 0, 1, 3]);
    expect(scene.effects.filter((effect) => effect.kind === "payout")).toEqual([payout(0, OWNER.id, 140), payout(1, ANNA.id, 60)]);
    expect(scene.seatKinds()).toEqual(["seated", "seated", "free", "seated"]);
  });
});

describe("PLAYING × the owner leaves (J14)", () => {
  it("they lose the fee and a bot takes the seat; the match goes on", () => {
    const scene = Scene.playing();
    const owner = scene.entryAt(0);
    scene.leave(OWNER);
    expect(scene.room.state).toBe("PLAYING");
    expect(scene.effects).toEqual([
      { kind: "forfeit", matchId: MATCH, entryId: owner },
      { kind: "botTakesOver", matchId: MATCH, seat: 0 },
      { kind: "changed" }
    ]);
  });

  it("after the match the payout is made as ever, and the room shows its last result to those still seated", () => {
    const scene = Scene.playing();
    const all = entries(scene);
    scene.leave(OWNER).after(60_000).end([0, 3, 1, 2]);
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", closesAt: START + 90_000, payout: { shares: [0, 60, 0, 140], burned: 0 } });
    expect(scene.seatKinds()).toEqual(["leaverBot", "seated", "seated", "seated"]);
    expect(scene.effects).toEqual([
      { kind: "settleBank", matchId: MATCH, entryIds: all.slice(1) },
      payout(3, CARL.id, 140),
      payout(1, ANNA.id, 60),
      { kind: "timer", at: START + 90_000 },
      { kind: "changed" }
    ]);
  });

  it("with nobody seated any more (the rest are away at the end), the result stands for those who watch; the pot burns as ever", () => {
    const scene = Scene.playing();
    const all = entries(scene);
    scene.leave(OWNER).disconnect(ANNA).disconnect(BEN).disconnect(CARL).end([0, 3, 1, 2]);
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", payout: { shares: [0, 0, 0, 0], burned: POT } });
    expect(scene.effects).toEqual([
      { kind: "settleBank", matchId: MATCH, entryIds: all.slice(1) },
      { kind: "burn", matchId: MATCH, amount: POT },
      { kind: "timer", at: START + 30_000 },
      { kind: "changed" }
    ]);
  });
});

describe("PLAYING × the owner disconnects", () => {
  it("autopilot, as for anyone", () => {
    const scene = Scene.playing().disconnect(OWNER);
    expect(scene.effects).toEqual([{ kind: "autopilot", matchId: MATCH, seat: 0, on: true }, { kind: "changed" }]);
  });

  it("still away at the end: RESULT keeps the owner's seat and gives them 10 s (the RESULT row), no prize", () => {
    const scene = Scene.playing().disconnect(OWNER).after(1_000).end([0, 1, 2, 3]);
    expect(scene.room).toMatchObject({ state: "RESULT", ownerGoneAt: START + 11_000, decideBy: START + 31_000 });
    expect(scene.seatKinds()).toEqual(["seated", "seated", "seated", "seated"]);
    expect(scene.effects.filter((effect) => effect.kind === "payout")).toEqual([payout(1, ANNA.id, 140), payout(2, BEN.id, 60)]);
    expect(scene.effects).toContainEqual({ kind: "timer", at: START + 11_000 });
  });
});

describe("PLAYING × the other events of the table (—)", () => {
  it("no countdown to end, no 30 s: a timer does nothing; 'Play again' is refused", () => {
    const scene = Scene.playing();
    const before = scene.room;
    scene.after(60_000).timer();
    expect(scene.room).toBe(before);
    expect(scene.effects).toEqual([]);
    scene.playAgain();
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
  });
});

describe("PLAYING × the match ends", () => {
  it("RESULT; every banked fee is settled first, then 70/30 to the best two eligible (07 'Izmaksa')", () => {
    const scene = Scene.playing();
    const all = entries(scene);
    scene.after(1_000).end([2, 0, 3, 1]);
    expect(scene.room).toMatchObject({ state: "RESULT", decideBy: START + 31_000, ownerGoneAt: null });
    expect(scene.seatKinds()).toEqual(["seated", "seated", "seated", "seated"]);
    expect(scene.effects).toEqual([
      { kind: "settleBank", matchId: MATCH, entryIds: all },
      payout(2, BEN.id, 140),
      payout(0, OWNER.id, 60),
      { kind: "timer", at: START + 31_000 },
      { kind: "changed" }
    ]);
  });

  it("the result keeps what each seat was paid and what nobody was: exactly the payouts made, seat by seat", () => {
    expect(Scene.playing().end([2, 0, 3, 1]).room).toMatchObject({ state: "RESULT", payout: { shares: [60, 0, 140, 0], burned: 0 } });
    // Ben, who won, is away at the end: the two best still there are paid (J15).
    expect(Scene.playing().disconnect(BEN).end([2, 3, 1, 0]).room).toMatchObject({ payout: { shares: [0, 60, 0, 140], burned: 0 } });
    // J17: a bot is ahead of the only human, who gets the 2nd share; the bot's burns.
    const alone = Scene.waiting().addBot(1).addBot(2).addBot(3).after(10_000).timer().end([1, 0, 2, 3]);
    expect(alone.room).toMatchObject({ state: "RESULT", payout: { shares: [15, 0, 0, 0], burned: 35 } });
    // J16, K4: nobody is there to be paid.
    const nobody = Scene.playing().disconnect(OWNER).disconnect(ANNA).disconnect(BEN).disconnect(CARL).end([3, 2, 1, 0]);
    expect(nobody.room).toMatchObject({ state: "RESULT", payout: { shares: [0, 0, 0, 0], burned: POT } });
  });

  it("a free match pays nothing, and its result says so by having no payout", () => {
    expect(Scene.playing(0).end([0, 1, 2, 3]).room).toMatchObject({ state: "RESULT", payout: null });
  });

  it("J17: the only eligible human, behind a bot, gets the 2nd share; the rest burns", () => {
    const scene = Scene.waiting().addBot(1).addBot(2).addBot(3).after(10_000).timer().end([1, 0, 2, 3]);
    expect(scene.effects.slice(0, 3)).toEqual([
      { kind: "settleBank", matchId: MATCH, entryIds: [`${ROOM_ID}:e0:s0`] },
      payout(0, OWNER.id, 15),
      { kind: "burn", matchId: MATCH, amount: 35 }
    ]);
  });

  it("an account deleted by the end has no share: the next two divide the pot, and a lone one behind a bot is paid by place", () => {
    const four = Scene.playing().end([0, 1, 2, 3], MATCH, [OWNER.id]);
    expect(four.effects.filter(({ kind }) => kind === "payout" || kind === "burn")).toEqual([payout(1, ANNA.id, 140), payout(2, BEN.id, 60)]);

    const two = Scene.waiting().seat(ANNA, 1).addBot(2).addBot(3).after(10_000).timer().end([2, 0, 1, 3], MATCH, [OWNER.id]);
    expect(two.effects.filter(({ kind }) => kind === "payout" || kind === "burn")).toEqual([{ kind: "burn", matchId: MATCH, amount: 100 }]);
  });

  it("K4: everyone away at the end: bots finished, the pot burns, the result stands", () => {
    const scene = Scene.playing().disconnect(OWNER).disconnect(ANNA).disconnect(BEN).disconnect(CARL);
    const all = entries(scene);
    scene.end([3, 2, 1, 0]);
    expect(scene.room.state).toBe("RESULT");
    expect(scene.effects.slice(0, 2)).toEqual([
      { kind: "settleBank", matchId: MATCH, entryIds: all },
      { kind: "burn", matchId: MATCH, amount: POT }
    ]);
    expect(scene.seatKinds()).toEqual(["seated", "free", "free", "free"]);
  });

  it("K5: everyone pressed Leave: the pot burns and the bots' result is the room's last", () => {
    const scene = Scene.playing().leave(ANNA).leave(BEN).leave(CARL).leave(OWNER).end([3, 2, 1, 0]);
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", closesAt: START + 30_000 });
    expect(scene.seatKinds()).toEqual(["leaverBot", "leaverBot", "leaverBot", "leaverBot"]);
    expect(scene.effects).toEqual([{ kind: "burn", matchId: MATCH, amount: POT }, { kind: "timer", at: START + 30_000 }, { kind: "changed" }]);
  });

  it("owner-added bots stay after the match; free room: no money at all", () => {
    const scene = Scene.waiting(0).addBot(1).seat(BEN, 2).seat(CARL, 3).after(10_000).timer().end([1, 2, 3, 0]);
    expect(scene.seatKinds()).toEqual(["seated", "bot", "seated", "seated"]);
    expect(scene.kinds()).toEqual(["timer", "changed"]);
  });

  it("a guest is never eligible (a registered human only, 07)", () => {
    const scene = Scene.waiting(0);
    expect(scene.room.state).toBe("WAITING");
    // Guests sit only in free rooms (J20), where the pot is 0, so the rule can only show as "no payout".
    scene.sit({ id: "guest-9", registered: false }, 1).seat(BEN, 2).seat(CARL, 3).after(10_000).timer().end([1, 0, 2, 3]);
    expect(scene.kinds()).not.toContain("payout");
  });

  it("a stale or repeated MATCH_ENDED is ignored", () => {
    const scene = Scene.playing();
    const before = scene.room;
    scene.end([0, 1, 2, 3], `${ROOM_ID}:m0`);
    expect(scene.room).toBe(before);
    expect(scene.effects).toEqual([]);
    scene.end([0, 1, 2, 3]);
    const result = scene.room;
    scene.end([0, 1, 2, 3], MATCH);
    expect(scene.room).toBe(result);
    expect(scene.effects).toEqual([]);
  });
});

describe("CLOSE while PLAYING (J22 deploy / J25 admin; K10, K11)", () => {
  it("the match is cancelled, every banked fee refunded", () => {
    const scene = Scene.playing();
    const all = entries(scene);
    scene.close("maintenance");
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "maintenance" });
    expect(scene.effects).toEqual([
      { kind: "cancelMatch", matchId: MATCH },
      ...[OWNER, ANNA, BEN, CARL].map((player, seat) => ({ kind: "refund", entryId: all[seat], userId: player.id, amount: FEE })),
      { kind: "closed", reason: "maintenance" },
      { kind: "forget" }
    ]);
  });

  it("a disconnected player's banked fee is refunded too; a leaver's forfeited fee is not, it burns", () => {
    const scene = Scene.playing();
    const all = entries(scene);
    scene.disconnect(BEN).leave(ANNA).close("admin");
    expect(scene.effects).toEqual([
      { kind: "cancelMatch", matchId: MATCH },
      { kind: "refund", entryId: all[0], userId: OWNER.id, amount: FEE },
      { kind: "refund", entryId: all[2], userId: BEN.id, amount: FEE },
      { kind: "refund", entryId: all[3], userId: CARL.id, amount: FEE },
      { kind: "burn", matchId: MATCH, amount: FEE },
      { kind: "closed", reason: "admin" },
      { kind: "forget" }
    ]);
  });

  it("a room of one coin: each banked coin refunded, the leaver's one coin burned", () => {
    const scene = Scene.playing(1);
    const all = entries(scene);
    scene.leave(CARL).close("admin");
    expect(scene.effects).toEqual([
      { kind: "cancelMatch", matchId: MATCH },
      { kind: "refund", entryId: all[0], userId: OWNER.id, amount: 1 },
      { kind: "refund", entryId: all[1], userId: ANNA.id, amount: 1 },
      { kind: "refund", entryId: all[2], userId: BEN.id, amount: 1 },
      { kind: "burn", matchId: MATCH, amount: 1 },
      { kind: "closed", reason: "admin" },
      { kind: "forget" }
    ]);
  });

  it("free room: cancelled, no money", () => {
    const scene = Scene.playing(0).leave(ANNA).close("admin");
    expect(scene.effects).toEqual([{ kind: "cancelMatch", matchId: MATCH }, { kind: "closed", reason: "admin" }, { kind: "forget" }]);
  });
});
