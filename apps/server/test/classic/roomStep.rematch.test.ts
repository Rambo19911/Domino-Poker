import { describe, expect, it } from "vitest";

import { ANNA, BEN, CARL, DORA, FEE, OWNER, ROOM_ID, Scene, T0 } from "./roomScene.js";

/** Design 05, the `REMATCH` column of the state × event table; 07 "Viens modelis" for the fees of a rematch. */

const HOUR = 60 * 60_000;
const ENDED = T0 + 10_000;
const SECOND = `${ROOM_ID}:m2`;

describe("REMATCH × a human sits / the owner adds a bot / 'Play again' (—)", () => {
  it("each is refused; a match ending is ignored", () => {
    const scene = Scene.rematch().sit(DORA, 1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "wrong_state" }]);
    scene.addBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    scene.playAgain();
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    const before = scene.room;
    scene.end([0, 1, 2, 3], `${ROOM_ID}:m1`);
    expect(scene.room).toBe(before);
  });
});

describe("REMATCH × the owner removes a bot", () => {
  it("the seat is free → WAITING; the fees of those who stay remain held", () => {
    const scene = Scene.waiting().seat(ANNA, 1).seat(BEN, 2).addBot(3).after(10_000).timer().end([0, 1, 2, 3]).playAgain();
    for (const entryId of scene.debited()) {
      scene.settle(entryId);
    }
    expect(scene.room.state).toBe("REMATCH");
    scene.removeBot(3);
    expect(scene.room).toMatchObject({ state: "WAITING" });
    expect(scene.seatKinds()).toEqual(["taken", "taken", "taken", "free"]);
    expect(scene.kinds()).toEqual(["timer", "changed"]);
  });
});

describe("REMATCH × a participant leaves (J9)", () => {
  it("the seat is free, their new fee refunded → WAITING; the others' new fees stay held (07)", () => {
    const scene = Scene.rematch();
    const anna = scene.entryAt(1);
    scene.after(5_000).leave(ANNA);
    expect(scene.room).toMatchObject({ state: "WAITING", expiresAt: ENDED + 5_000 + HOUR });
    expect(scene.seatKinds()).toEqual(["taken", "free", "taken", "taken"]);
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE },
      { kind: "timer", at: ENDED + 5_000 + HOUR },
      { kind: "changed" }
    ]);
  });

  it("leaving while the new fee is still being debited: refunded when the debit settles", () => {
    const scene = Scene.result().playAgain();
    const anna = scene.entryAt(1);
    scene.leave(ANNA);
    expect(scene.room.state).toBe("WAITING");
    expect(scene.kinds()).not.toContain("refund");
    scene.settle(anna);
    expect(scene.effects).toEqual([{ kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE }]);
  });
});

describe("REMATCH × a participant disconnects (K1)", () => {
  it("as leaving: the seat is free, the new fee refunded → WAITING", () => {
    const scene = Scene.rematch();
    const carl = scene.entryAt(3);
    scene.disconnect(CARL);
    expect(scene.room.state).toBe("WAITING");
    expect(scene.effects[0]).toEqual({ kind: "refund", entryId: carl, userId: CARL.id, amount: FEE });
  });
});

describe("REMATCH × the owner leaves", () => {
  it("CLOSED (owner_left), every new fee refunded", () => {
    const scene = Scene.rematch().leave(OWNER);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.kinds()).toEqual(["refund", "refund", "refund", "refund", "timer", "closed", "forget"]);
  });
});

describe("REMATCH × the owner disconnects (J4)", () => {
  it("10 s, then CLOSED (owner_gone) with the new fees refunded; the rematch does not start", () => {
    const scene = Scene.rematch().after(9_000).disconnect(OWNER);
    expect(scene.effects).toEqual([{ kind: "timer", at: ENDED + 19_000 }, { kind: "changed" }]);
    scene.after(10_000).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_gone" });
    expect(scene.kinds()).toEqual(["refund", "refund", "refund", "refund", "timer", "closed", "forget"]);
  });
});

describe("REMATCH × its 20 s end", () => {
  it("PLAYING the next match; the held new fees become its pot", () => {
    const scene = Scene.rematch();
    const entries = ([0, 1, 2, 3] as const).map((seat) => scene.entryAt(seat));
    scene.after(19_999).timer();
    expect(scene.room.state).toBe("REMATCH");
    scene.after(1).timer();
    expect(scene.room).toMatchObject({ state: "PLAYING", pot: 4 * FEE, matches: 2 });
    expect(scene.effects.slice(0, 2)).toEqual([
      { kind: "bank", matchId: SECOND, entryIds: entries, pot: 4 * FEE },
      {
        kind: "startMatch",
        matchId: SECOND,
        rules: "classic",
        target: 100,
        players: [OWNER, ANNA, BEN, CARL].map((player) => ({ kind: "human", playerId: player.id, registered: true }))
      }
    ]);
  });

  it("free room: the next match starts with nothing banked", () => {
    const scene = Scene.result(0).playAgain().after(20_000).timer();
    expect(scene.room.state).toBe("PLAYING");
    expect(scene.kinds()).toEqual(["startMatch", "timer", "changed"]);
  });

  it("a fee still on its way at 20 s: the match starts when it settles", () => {
    const scene = Scene.result().playAgain();
    const [owner, anna, ben, carl] = scene.debited();
    scene.settle(owner as string).settle(anna as string).settle(ben as string).after(20_000).timer();
    expect(scene.room.state).toBe("REMATCH");
    scene.settle(carl as string);
    expect(scene.room).toMatchObject({ state: "PLAYING", matches: 2 });
    expect(scene.kinds()).toEqual(["bank", "startMatch", "changed"]);
  });

  it("the last fee settling before the 20 s arms the timer for them", () => {
    const scene = Scene.result().playAgain();
    const debits = scene.debited();
    for (const entryId of debits.slice(0, 3)) {
      scene.settle(entryId);
    }
    expect(scene.effects).toEqual([{ kind: "changed" }]);
    scene.settle(debits[3] as string);
    expect(scene.effects).toEqual([{ kind: "timer", at: ENDED + 20_000 }, { kind: "changed" }]);
  });
});

describe("07: a balance too small for the rematch's new fee", () => {
  it("that seat is free and the room goes to WAITING; the others' fees stay held", () => {
    const scene = Scene.result().playAgain();
    const [owner, anna, ben, carl] = scene.debited();
    scene.settle(owner as string).settle(anna as string).settle(carl as string).settle(ben as string, false);
    expect(scene.room.state).toBe("WAITING");
    expect(scene.seatKinds()).toEqual(["taken", "taken", "free", "taken"]);
    expect(scene.effects[0]).toEqual({ kind: "reject", playerId: BEN.id, code: "insufficient_coins" });
    expect(scene.kinds()).not.toContain("refund");
  });

  it("the owner's balance too small: the owner has no seat, so the room closes and the others are refunded", () => {
    const scene = Scene.result().playAgain();
    const [owner, anna, ben, carl] = scene.debited();
    scene.settle(anna as string).settle(ben as string).settle(carl as string).settle(owner as string, false);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual([
      { kind: "reject", playerId: OWNER.id, code: "insufficient_coins" },
      { kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE },
      { kind: "refund", entryId: ben, userId: BEN.id, amount: FEE },
      { kind: "refund", entryId: carl, userId: CARL.id, amount: FEE },
      { kind: "closed", reason: "owner_left" },
      { kind: "forget" }
    ]);
  });
});

describe("CLOSE while REMATCH (J22, J25)", () => {
  it("held new fees refunded now, those still on their way when they settle", () => {
    const scene = Scene.result().playAgain();
    const [owner, anna] = scene.debited();
    scene.settle(owner as string).close("maintenance");
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: owner, userId: OWNER.id, amount: FEE },
      { kind: "closed", reason: "maintenance" }
    ]);
    scene.settle(anna as string);
    expect(scene.effects).toEqual([{ kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE }]);
  });
});
