import { describe, expect, it } from "vitest";

import { ANNA, BEN, CARL, DORA, FEE, OWNER, ROOM_ID, Scene, T0 } from "./roomScene.js";

/** Design 05, the `RESULT` column of the state × event table, with J9, J12, J13 and K6. */

const HOUR = 60 * 60_000;
const ENDED = T0 + 10_000;

describe("RESULT × a human sits / the owner adds or removes a bot (—)", () => {
  it("each is refused", () => {
    const scene = Scene.result().leave(ANNA).sit(DORA, 1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "wrong_state" }]);
    scene.addBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    scene.removeBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
  });
});

describe("RESULT × a participant leaves (J12)", () => {
  it("before the owner decides: the seat is free, no money moves (their fee was settled)", () => {
    const scene = Scene.result().leave(ANNA);
    expect(scene.room.state).toBe("RESULT");
    expect(scene.seatKinds()).toEqual(["seated", "free", "seated", "seated"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
  });

  it("the result still shows what the match paid, also to a seat now free", () => {
    const paid = Scene.result();
    expect(paid.room).toMatchObject({ payout: { shares: [140, 60, 0, 0], burned: 0 } });
    expect(paid.leave(ANNA).room).toMatchObject({ state: "RESULT", payout: { shares: [140, 60, 0, 0], burned: 0 } });
  });

  it("the next match starts with no payout of the last one", () => {
    expect(Scene.result().playAgain().room).not.toHaveProperty("payout");
  });

  it("someone not seated cannot leave", () => {
    const scene = Scene.result().leave(DORA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "not_seated" }]);
  });
});

describe("RESULT × a participant disconnects (K6)", () => {
  it("as leaving: the seat is free", () => {
    const scene = Scene.result().disconnect(BEN);
    expect(scene.seatKinds()).toEqual(["seated", "seated", "free", "seated"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
    const before = scene.room;
    scene.disconnect(BEN).reconnect(BEN);
    expect(scene.room).toBe(before);
  });
});

describe("RESULT × the owner leaves ('Leave')", () => {
  it("CLOSED (owner_left); nothing is held, so nothing is refunded", () => {
    const scene = Scene.result().leave(OWNER);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual([{ kind: "timer", at: null }, { kind: "closed", reason: "owner_left" }, { kind: "forget" }]);
  });
});

describe("RESULT × the owner disconnects", () => {
  it("10 s, then CLOSED (owner_gone)", () => {
    const scene = Scene.result().after(5_000).disconnect(OWNER);
    expect(scene.effects).toEqual([{ kind: "timer", at: ENDED + 15_000 }, { kind: "changed" }]);
    scene.after(10_000).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_gone" });
  });

  it("a second disconnect does not move the 10 s", () => {
    const scene = Scene.result().disconnect(OWNER).after(4_000).disconnect(OWNER);
    expect(scene.effects).toEqual([]);
    expect(scene.room).toMatchObject({ ownerGoneAt: ENDED + 10_000 });
  });

  it("back in time: the 30 s go on", () => {
    const scene = Scene.result().after(5_000).disconnect(OWNER).after(5_000).reconnect(OWNER);
    expect(scene.effects).toEqual([{ kind: "timer", at: ENDED + 30_000 }, { kind: "changed" }]);
    scene.after(5_000).timer();
    expect(scene.room.state).toBe("RESULT");
  });
});

describe("RESULT × 'Play again' (J9, J10)", () => {
  it("all four seats held → REMATCH of 20 s; a new fee is debited from everyone who stays, under new entry ids", () => {
    const scene = Scene.result().after(3_000).playAgain();
    expect(scene.room).toMatchObject({ state: "REMATCH", startsAt: ENDED + 23_000, entries: 8 });
    expect(scene.seatKinds()).toEqual(["reserved", "reserved", "reserved", "reserved"]);
    expect(scene.effects).toEqual([
      ...[OWNER, ANNA, BEN, CARL].map((player, seat) => ({ kind: "debit", entryId: `${ROOM_ID}:e${4 + seat}:s${seat}`, seat, userId: player.id, amount: FEE })),
      { kind: "timer", at: null },
      { kind: "changed" }
    ]);
  });

  it("free room: REMATCH with the seats taken at once, and its 20 s timer", () => {
    const scene = Scene.result(0).playAgain();
    expect(scene.room.state).toBe("REMATCH");
    expect(scene.seatKinds()).toEqual(["taken", "taken", "taken", "taken"]);
    expect(scene.effects).toEqual([{ kind: "timer", at: ENDED + 20_000 }, { kind: "changed" }]);
  });

  it("owner-added bots stay and pay nothing", () => {
    const scene = Scene.waiting().addBot(1).addBot(2).addBot(3).after(10_000).timer().end([0, 1, 2, 3]).playAgain();
    expect(scene.room.state).toBe("REMATCH");
    expect(scene.seatKinds()).toEqual(["reserved", "bot", "bot", "bot"]);
    expect(scene.kinds()).toEqual(["debit", "timer", "changed"]);
  });

  it("a seat is free → WAITING; whoever stays still pays a new fee for the next match", () => {
    const scene = Scene.result().leave(ANNA).after(2_000).playAgain();
    expect(scene.room).toMatchObject({ state: "WAITING", expiresAt: ENDED + 2_000 + HOUR });
    expect(scene.seatKinds()).toEqual(["reserved", "free", "reserved", "reserved"]);
    expect(scene.effects).toEqual([
      { kind: "debit", entryId: `${ROOM_ID}:e4:s0`, seat: 0, userId: OWNER.id, amount: FEE },
      { kind: "debit", entryId: `${ROOM_ID}:e5:s2`, seat: 2, userId: BEN.id, amount: FEE },
      { kind: "debit", entryId: `${ROOM_ID}:e6:s3`, seat: 3, userId: CARL.id, amount: FEE },
      { kind: "timer", at: ENDED + 2_000 + HOUR },
      { kind: "changed" }
    ]);
  });

  it("only the owner sees and presses 'Play again'", () => {
    const scene = Scene.result().playAgain(ANNA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "not_owner" }]);
  });
});

describe("RESULT × 30 s without the owner's decision (J13)", () => {
  it("CLOSED (expired)", () => {
    const scene = Scene.result().after(29_999).timer();
    expect(scene.room.state).toBe("RESULT");
    scene.after(1).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "game_over" });
    expect(scene.effects).toEqual([{ kind: "timer", at: null }, { kind: "closed", reason: "game_over" }, { kind: "forget" }]);
  });
});

describe("RESULT × the other events of the table (—)", () => {
  it("no countdown to end before 30 s; a match ending is ignored", () => {
    const scene = Scene.result();
    const before = scene.room;
    scene.after(10_000).timer().end([0, 1, 2, 3], `${ROOM_ID}:m1`);
    expect(scene.room).toBe(before);
    expect(scene.effects).toEqual([]);
  });
});

describe("CLOSE while RESULT (J22, J25)", () => {
  it("CLOSED with that reason; nothing is held", () => {
    const scene = Scene.result().close("admin");
    expect(scene.effects).toEqual([{ kind: "timer", at: null }, { kind: "closed", reason: "admin" }, { kind: "forget" }]);
  });
});
