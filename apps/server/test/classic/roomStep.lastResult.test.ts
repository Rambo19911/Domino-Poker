import { describe, expect, it } from "vitest";

import { ANNA, BEN, CARL, DORA, FEE, OWNER, ROOM_ID, Scene, T0 } from "./roomScene.js";

/**
 * J14, the owner's decision of 2026-12-21: a match its owner left ends in the
 * room's last result. Whoever is still seated sees the places and the payout;
 * nobody holds the owner's role, so nothing can follow it, and the room closes
 * (`owner_left`) after the 30 s a result is shown for (J13) or with its last
 * person, whichever is first.
 */

const ENDED = T0 + 10_000;
const CLOSES = ENDED + 30_000;
const CLOSED_BY_ITSELF = [{ kind: "timer", at: null }, { kind: "closed", reason: "owner_left" }, { kind: "forget" }];

describe("LAST_RESULT: what it holds", () => {
  it("the seats of those still there, what the match paid, and when the room closes; no owner's time to choose, no owner to wait for", () => {
    const scene = Scene.lastResult();
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", closesAt: CLOSES, payout: { shares: [0, 140, 60, 0], burned: 0 } });
    expect(scene.seatKinds()).toEqual(["leaverBot", "seated", "seated", "seated"]);
    expect(scene.room).not.toHaveProperty("decideBy");
    expect(scene.room).not.toHaveProperty("ownerGoneAt");
  });

  it("a free match: the same, with no payout", () => {
    const scene = Scene.lastResult(0);
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", closesAt: CLOSES, payout: null });
    expect(scene.effects).toEqual([{ kind: "timer", at: CLOSES }, { kind: "changed" }]);
  });

  it("one person is enough to show it to; the owner's bots stay where they sat", () => {
    const scene = Scene.waiting().addBot(1).addBot(2).seat(CARL, 3).after(10_000).timer().leave(OWNER).end([3, 1, 2, 0]);
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", payout: { shares: [0, 0, 0, 2 * FEE], burned: 0 } });
    expect(scene.seatKinds()).toEqual(["leaverBot", "bot", "bot", "seated"]);
  });

  it("nobody will sit down again, so the bot of everyone who left keeps the seat it played (the result names it); one away at the end has none (J15)", () => {
    const scene = Scene.playing().leave(OWNER).leave(BEN).disconnect(CARL).end([0, 1, 2, 3]);
    expect(scene.seatKinds()).toEqual(["leaverBot", "seated", "leaverBot", "free"]);
  });
});

describe("LAST_RESULT × nothing can follow it", () => {
  it("'Play again' is refused to everyone, the owner who left included: the room has no rematch", () => {
    const scene = Scene.lastResult();
    const before = scene.room;
    for (const player of [OWNER, ANNA, DORA]) {
      scene.playAgain(player);
      expect(scene.effects).toEqual([{ kind: "reject", playerId: player.id, code: "wrong_state" }]);
      expect(scene.room).toBe(before);
    }
  });

  it("nobody sits, and no bot is added or removed, a free seat or not", () => {
    const scene = Scene.lastResult();
    const before = scene.room;
    scene.sit(DORA, 0);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "wrong_state" }]);
    scene.sit(OWNER, 0);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    scene.addBot(0);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    scene.removeBot(1, ANNA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "wrong_state" }]);
    expect(scene.room).toBe(before);
  });

  it("the owner who left has no seat in it: their 'Leave' is refused, their connection coming or going changes nothing", () => {
    const scene = Scene.lastResult();
    const before = scene.room;
    scene.leave(OWNER);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "not_seated" }]);
    scene.disconnect(OWNER);
    expect(scene.effects).toEqual([]);
    scene.reconnect(OWNER);
    expect(scene.effects).toEqual([]);
    expect(scene.room).toBe(before);
  });

  it("a match ending again, or a late debit settling, is ignored", () => {
    const scene = Scene.lastResult();
    const before = scene.room;
    scene.end([3, 2, 1, 0], `${ROOM_ID}:m1`).settle(`${ROOM_ID}:e1:s1`);
    expect(scene.room).toBe(before);
    expect(scene.effects).toEqual([]);
  });
});

describe("LAST_RESULT × a participant leaves or disconnects (J12, K6)", () => {
  it("leaving costs nothing: the seat is free, the others still see the result", () => {
    const scene = Scene.lastResult().leave(ANNA);
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", closesAt: CLOSES, payout: { shares: [0, 140, 60, 0], burned: 0 } });
    expect(scene.seatKinds()).toEqual(["leaverBot", "free", "seated", "seated"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
  });

  it("a disconnect is as leaving; coming back finds no seat", () => {
    const scene = Scene.lastResult().disconnect(BEN);
    expect(scene.seatKinds()).toEqual(["leaverBot", "seated", "free", "seated"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
    const before = scene.room;
    scene.disconnect(BEN).reconnect(BEN);
    expect(scene.room).toBe(before);
    expect(scene.effects).toEqual([]);
  });

  it("someone not seated cannot leave", () => {
    const scene = Scene.lastResult().leave(DORA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "not_seated" }]);
  });

  it("the last person leaves: nobody is left to show it to, so the room is CLOSED (owner_left) before its 30 s", () => {
    const scene = Scene.lastResult().leave(ANNA).leave(BEN);
    expect(scene.room.state).toBe("LAST_RESULT");
    scene.after(1_000).leave(CARL);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual(CLOSED_BY_ITSELF);
  });

  it("the last person disconnects: the same", () => {
    const scene = Scene.lastResult().leave(ANNA).disconnect(BEN).disconnect(CARL);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual(CLOSED_BY_ITSELF);
  });

  it("the owner's bots are nobody to show it to", () => {
    const scene = Scene.waiting(0).addBot(1).addBot(2).seat(CARL, 3).after(10_000).timer().leave(OWNER).end([3, 1, 2, 0]).leave(CARL);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
  });
});

describe("LAST_RESULT × the 30 s a result is shown for (J13)", () => {
  it("CLOSED (owner_left) when they are over, not a moment before; no money moves", () => {
    const scene = Scene.lastResult().after(29_999).timer();
    expect(scene.room.state).toBe("LAST_RESULT");
    expect(scene.effects).toEqual([]);
    scene.after(1).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual(CLOSED_BY_ITSELF);
  });

  it("the 30 s run from the match's end, whoever leaves meanwhile", () => {
    const scene = Scene.lastResult().after(12_000).leave(ANNA).after(17_999).timer();
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", closesAt: CLOSES });
    scene.after(1).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
  });
});

describe("CLOSE while LAST_RESULT (J22, J25)", () => {
  it("CLOSED with that reason; nothing is held, so nothing is refunded", () => {
    for (const reason of ["admin", "maintenance"] as const) {
      const scene = Scene.lastResult().close(reason);
      expect(scene.room).toMatchObject({ state: "CLOSED", reason });
      expect(scene.effects).toEqual([{ kind: "timer", at: null }, { kind: "closed", reason }, { kind: "forget" }]);
    }
  });
});

describe("the money of a match its owner left is what it was before the room showed its result", () => {
  const money = (scene: Scene) => scene.effects.filter((effect) => ["settleBank", "payout", "burn", "refund", "debit", "forfeit"].includes(effect.kind));

  it("the pot is settled and paid once, at the match's end; nothing after it moves a coin", () => {
    const scene = Scene.playing().leave(OWNER).end([0, 3, 1, 2]);
    expect(money(scene)).toEqual([
      { kind: "settleBank", matchId: `${ROOM_ID}:m1`, entryIds: [`${ROOM_ID}:e1:s1`, `${ROOM_ID}:e2:s2`, `${ROOM_ID}:e3:s3`] },
      { kind: "payout", matchId: `${ROOM_ID}:m1`, ref: `${ROOM_ID}:m1:3`, userId: CARL.id, amount: 140 },
      { kind: "payout", matchId: `${ROOM_ID}:m1`, ref: `${ROOM_ID}:m1:1`, userId: ANNA.id, amount: 60 }
    ]);
    for (const next of [() => scene.leave(ANNA), () => scene.disconnect(BEN), () => scene.after(30_000).timer()]) {
      expect(money(next())).toEqual([]);
    }
    expect(scene.room.state).toBe("CLOSED");
  });

  it("J17: the owner's share burns with them gone, as it did", () => {
    const scene = Scene.playing().leave(OWNER).disconnect(ANNA).disconnect(BEN).end([0, 3, 1, 2]);
    expect(money(scene)).toEqual([
      { kind: "settleBank", matchId: `${ROOM_ID}:m1`, entryIds: [`${ROOM_ID}:e1:s1`, `${ROOM_ID}:e2:s2`, `${ROOM_ID}:e3:s3`] },
      { kind: "payout", matchId: `${ROOM_ID}:m1`, ref: `${ROOM_ID}:m1:3`, userId: CARL.id, amount: 60 },
      { kind: "burn", matchId: `${ROOM_ID}:m1`, amount: 140 }
    ]);
    expect(scene.room).toMatchObject({ state: "LAST_RESULT", payout: { shares: [0, 0, 0, 60], burned: 140 } });
    expect(scene.seatKinds()).toEqual(["leaverBot", "free", "free", "seated"]);
  });
});
