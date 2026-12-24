import { describe, expect, it } from "vitest";

import { ANNA, BEN, CARL, DORA, FEE, GUEST, OWNER, ROOM_ID, Scene, T0 } from "./roomScene.js";

/** Design 05, the `COUNTDOWN` column of the state × event table; 07 "Sacensības" for timers that meet. */

const HOUR = 60 * 60_000;
const STARTS = T0 + 10_000;
const MATCH = `${ROOM_ID}:m1`;

const humans = (...ids: string[]) => ids.map((playerId) => ({ kind: "human", playerId, registered: true }));

describe("COUNTDOWN × a human sits / the owner adds a bot (—)", () => {
  it("there is no free seat to sit on or to put a bot on", () => {
    const scene = Scene.countdown().sit(DORA, 1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "wrong_state" }]);
    scene.addBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    expect(scene.room.state).toBe("COUNTDOWN");
  });
});

describe("COUNTDOWN × the owner removes a bot", () => {
  it("the seat is free → WAITING; the countdown stops", () => {
    const scene = Scene.waiting().seat(ANNA, 1).seat(BEN, 2).addBot(3);
    expect(scene.room.state).toBe("COUNTDOWN");
    scene.after(4_000).removeBot(3);
    expect(scene.room).toMatchObject({ state: "WAITING", expiresAt: T0 + 4_000 + HOUR });
    expect(scene.seatKinds()).toEqual(["taken", "taken", "taken", "free"]);
    expect(scene.effects).toEqual([{ kind: "timer", at: T0 + 4_000 + HOUR }, { kind: "changed" }]);
  });

  it("07: removing a bot beats the countdown's end at the same instant", () => {
    const scene = Scene.waiting().seat(ANNA, 1).seat(BEN, 2).addBot(3).after(10_000).removeBot(3);
    expect(scene.room.state).toBe("WAITING");
  });

  it("only the owner, only a bot", () => {
    const scene = Scene.waiting().seat(ANNA, 1).seat(BEN, 2).addBot(3).removeBot(3, ANNA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "not_owner" }]);
    scene.removeBot(2);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "not_a_bot" }]);
  });
});

describe("COUNTDOWN × a participant leaves", () => {
  it("the seat is free, the fee refunded → WAITING", () => {
    const scene = Scene.countdown();
    const ben = scene.entryAt(2);
    scene.leave(BEN);
    expect(scene.room.state).toBe("WAITING");
    expect(scene.seatKinds()).toEqual(["taken", "taken", "free", "taken"]);
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: ben, userId: BEN.id, amount: FEE },
      { kind: "timer", at: T0 + HOUR },
      { kind: "changed" }
    ]);
  });

  it("07: leaving beats the countdown's end at the same instant: a refund, not a forfeit", () => {
    const scene = Scene.countdown();
    const ben = scene.entryAt(2);
    scene.after(10_000).leave(BEN);
    expect(scene.room.state).toBe("WAITING");
    expect(scene.effects[0]).toEqual({ kind: "refund", entryId: ben, userId: BEN.id, amount: FEE });
    scene.timer();
    expect(scene.room.state).toBe("WAITING");
  });

  it("someone not seated cannot leave", () => {
    const scene = Scene.countdown().leave(DORA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "not_seated" }]);
  });
});

describe("COUNTDOWN × a participant disconnects (J4, K1)", () => {
  it("as leaving: the seat is free, the fee refunded → WAITING", () => {
    const scene = Scene.countdown();
    const carl = scene.entryAt(3);
    scene.disconnect(CARL);
    expect(scene.room.state).toBe("WAITING");
    expect(scene.effects[0]).toEqual({ kind: "refund", entryId: carl, userId: CARL.id, amount: FEE });
  });
});

describe("COUNTDOWN × the owner leaves", () => {
  it("CLOSED (owner_left), every fee refunded", () => {
    const scene = Scene.countdown();
    const entries = [0, 1, 2, 3].map((seat) => scene.entryAt(seat as 0 | 1 | 2 | 3));
    scene.leave(OWNER);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual([
      ...[OWNER, ANNA, BEN, CARL].map((player, seat) => ({ kind: "refund", entryId: entries[seat], userId: player.id, amount: FEE })),
      { kind: "timer", at: null },
      { kind: "closed", reason: "owner_left" },
      { kind: "forget" }
    ]);
  });
});

describe("COUNTDOWN × the owner disconnects (J4, K2)", () => {
  it("10 s, then CLOSED (owner_gone) with every fee refunded, if the countdown has not ended first", () => {
    const scene = Scene.waiting().seat(ANNA, 1).seat(BEN, 2).disconnect(OWNER);
    scene.after(2_000).seat(CARL, 3);
    expect(scene.room).toMatchObject({ state: "COUNTDOWN", ownerGoneAt: T0 + 10_000, startsAt: T0 + 12_000 });
    scene.after(8_000).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_gone" });
    expect(scene.kinds()).toEqual(["refund", "refund", "refund", "refund", "timer", "closed", "forget"]);
  });

  it("07: the owner's 10 s ending with the countdown closes the room, and the match does not start", () => {
    const scene = Scene.countdown().disconnect(OWNER).after(10_000).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_gone" });
    expect(scene.kinds()).not.toContain("startMatch");
  });

  it("the countdown goes on while the owner is away; back in time, nothing changes", () => {
    const scene = Scene.countdown().after(1_000).disconnect(OWNER);
    expect(scene.room).toMatchObject({ state: "COUNTDOWN", startsAt: STARTS, ownerGoneAt: T0 + 11_000 });
    expect(scene.effects).toEqual([{ kind: "changed" }]);
    scene.after(2_000).reconnect(OWNER);
    expect(scene.room).toMatchObject({ state: "COUNTDOWN", startsAt: STARTS, ownerGoneAt: null });
  });

  it("the countdown ending before the owner's 10 s starts the match with the owner on autopilot", () => {
    const scene = Scene.countdown().after(5_000).disconnect(OWNER).after(5_000).timer();
    expect(scene.room.state).toBe("PLAYING");
    expect(scene.effects).toContainEqual({ kind: "autopilot", matchId: MATCH, seat: 0, on: true });
    expect(scene.room.state === "PLAYING" && scene.room.seats[0]).toMatchObject({ kind: "human", connected: false });
  });
});

describe("COUNTDOWN × the countdown ends", () => {
  it("PLAYING; the held fees become the pot and no coins move (07 'Viens modelis')", () => {
    const scene = Scene.countdown();
    const entries = [0, 1, 2, 3].map((seat) => scene.entryAt(seat as 0 | 1 | 2 | 3));
    scene.after(9_999).timer();
    expect(scene.room.state).toBe("COUNTDOWN");
    expect(scene.effects).toEqual([]);
    scene.after(1).timer();
    expect(scene.room).toMatchObject({ state: "PLAYING", pot: 4 * FEE, matches: 1 });
    expect(scene.effects).toEqual([
      { kind: "bank", matchId: MATCH, entryIds: entries, pot: 4 * FEE },
      { kind: "startMatch", matchId: MATCH, rules: "classic", target: 100, players: humans(OWNER.id, ANNA.id, BEN.id, CARL.id) },
      { kind: "timer", at: null },
      { kind: "changed" }
    ]);
  });

  it("bots sit in the match and pay nothing: the pot is the humans' fees", () => {
    const scene = Scene.waiting().addBot(1).seat(BEN, 2).addBot(3).after(10_000).timer();
    expect(scene.room).toMatchObject({ state: "PLAYING", pot: 2 * FEE });
    expect(scene.effects[0]).toEqual({ kind: "bank", matchId: MATCH, entryIds: [`${ROOM_ID}:e0:s0`, `${ROOM_ID}:e1:s2`], pot: 2 * FEE });
    expect(scene.effects[1]).toEqual({
      kind: "startMatch",
      matchId: MATCH,
      rules: "classic",
      target: 100,
      players: [{ kind: "human", playerId: OWNER.id, registered: true }, { kind: "bot" }, { kind: "human", playerId: BEN.id, registered: true }, { kind: "bot" }]
    });
  });

  it("a guest at a free table starts the match as a guest: the table knows whose results count (J21)", () => {
    const scene = Scene.waiting(0).seat(GUEST, 1).addBot(2).addBot(3).after(10_000).timer();
    expect(scene.effects[0]).toMatchObject({
      kind: "startMatch",
      players: [{ kind: "human", playerId: OWNER.id, registered: true }, { kind: "human", playerId: GUEST.id, registered: false }, { kind: "bot" }, { kind: "bot" }]
    });
  });

  it("free room: the match starts, nothing is banked", () => {
    const scene = Scene.countdown(0).after(10_000).timer();
    expect(scene.room).toMatchObject({ state: "PLAYING", pot: 0 });
    expect(scene.kinds()).toEqual(["startMatch", "timer", "changed"]);
  });
});

describe("COUNTDOWN × the other events of the table (—)", () => {
  it("'Play again' is refused, a match ending ignored, 30 s means nothing", () => {
    const scene = Scene.countdown().playAgain();
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
    const before = scene.room;
    scene.end([0, 1, 2, 3], MATCH);
    expect(scene.room).toBe(before);
    expect(scene.effects).toEqual([]);
  });
});

describe("CLOSE (admin J25 / maintenance J22) while COUNTDOWN", () => {
  it("K10/K11: every fee refunded", () => {
    const scene = Scene.countdown().close("admin");
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "admin" });
    expect(scene.kinds()).toEqual(["refund", "refund", "refund", "refund", "timer", "closed", "forget"]);
  });
});
