import { describe, expect, it } from "vitest";

import { ANNA, BEN, CARL, DORA, FEE, GUEST, OWNER, ROOM_ID, Scene, T0 } from "./roomScene.js";

/**
 * Design 05, the `WAITING` column of the state × event table, and the rows
 * of 07 (K1, K2, K8, K9, K13) that happen while a room waits. One test per cell.
 */

const HOUR = 60 * 60_000;

describe("creating a room", () => {
  it("paid room: the owner is at seat 0 at once, reserved while the fee is debited (J10)", () => {
    const scene = Scene.created();
    expect(scene.room.state).toBe("WAITING");
    expect(scene.seatKinds()).toEqual(["reserved", "free", "free", "free"]);
    expect(scene.effects).toEqual([
      { kind: "debit", entryId: `${ROOM_ID}:e0:s0`, seat: 0, userId: OWNER.id, amount: FEE },
      { kind: "timer", at: T0 + HOUR },
      { kind: "changed" }
    ]);
  });

  it("free room (J2, fee 0): the owner's seat is taken at once and no money moves", () => {
    const scene = Scene.created(0);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "timer", at: T0 + HOUR }, { kind: "changed" }]);
  });

  it("the owner's debit settling takes the seat", () => {
    const scene = Scene.created();
    scene.settle(scene.entryAt(0));
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
  });

  it("K8 for the owner: their debit fails, so they have no seat and the room closes", () => {
    const scene = Scene.created();
    const entryId = scene.entryAt(0);
    scene.settle(entryId, false);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual([
      { kind: "reject", playerId: OWNER.id, code: "insufficient_coins" },
      { kind: "timer", at: null },
      { kind: "closed", reason: "owner_left" },
      { kind: "forget" }
    ]);
  });
});

describe("WAITING × a human sits on a free seat", () => {
  it("free room: the seat is taken at once", () => {
    const scene = Scene.waiting(0).sit(ANNA, 2);
    expect(scene.seatKinds()).toEqual(["taken", "free", "taken", "free"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
  });

  it("paid room: the seat is reserved and the fee debited under a new entry id", () => {
    const scene = Scene.waiting().sit(ANNA, 2);
    expect(scene.seatKinds()).toEqual(["taken", "free", "reserved", "free"]);
    expect(scene.effects).toEqual([{ kind: "debit", entryId: `${ROOM_ID}:e1:s2`, seat: 2, userId: ANNA.id, amount: FEE }, { kind: "changed" }]);
  });

  it("paid room: ENTRY_SETTLED ok takes the reserved seat", () => {
    const scene = Scene.waiting().sit(ANNA, 2);
    scene.settle(scene.entryAt(2));
    expect(scene.seatKinds()).toEqual(["taken", "free", "taken", "free"]);
    expect(scene.room.state).toBe("WAITING");
  });

  it("K8: the debit fails, so the seat is free again and the player hears insufficient_coins", () => {
    const scene = Scene.waiting().sit(ANNA, 2);
    scene.settle(scene.entryAt(2), false);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "insufficient_coins" }, { kind: "changed" }]);
  });

  it("4/4 taken → COUNTDOWN of 10 s (J5)", () => {
    const scene = Scene.waiting().seat(ANNA, 1).seat(BEN, 2).sit(CARL, 3);
    expect(scene.room.state).toBe("WAITING");
    scene.settle(scene.entryAt(3));
    expect(scene.room).toMatchObject({ state: "COUNTDOWN", startsAt: T0 + 10_000 });
    expect(scene.effects).toEqual([{ kind: "timer", at: T0 + 10_000 }, { kind: "changed" }]);
  });

  it("4/4 in a free room → COUNTDOWN on the fourth sit", () => {
    const scene = Scene.waiting(0).sit(ANNA, 1).sit(BEN, 2).sit(CARL, 3);
    expect(scene.room.state).toBe("COUNTDOWN");
  });

  it("a reserved seat is not taken: four seats with one reserved is still WAITING", () => {
    const scene = Scene.waiting().seat(ANNA, 1).seat(BEN, 2).sit(CARL, 3);
    expect(scene.seatKinds()).toEqual(["taken", "taken", "taken", "reserved"]);
    expect(scene.room.state).toBe("WAITING");
  });

  it("07 'Sacensības': a second click on a reserved seat hears seat_taken", () => {
    const scene = Scene.waiting().sit(ANNA, 2).sit(BEN, 2);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: BEN.id, code: "seat_taken" }]);
    expect(scene.seatKinds()).toEqual(["taken", "free", "reserved", "free"]);
  });

  it("J8: a human cannot sit on a bot's seat", () => {
    const scene = Scene.waiting().addBot(1).sit(ANNA, 1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "seat_taken" }]);
  });

  it("K12, J19: a player already in the room cannot take a second seat (a repeated SIT is a no-op)", () => {
    const scene = Scene.waiting().sit(ANNA, 2);
    const before = scene.room;
    scene.sit(ANNA, 2);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "already_seated" }]);
    scene.sit(ANNA, 3);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "already_seated" }]);
    expect(scene.room).toBe(before);
  });

  it("J20: a guest sits in a free room", () => {
    const scene = Scene.waiting(0).sit(GUEST, 1);
    expect(scene.seatKinds()).toEqual(["taken", "taken", "free", "free"]);
  });

  it("J20: a guest cannot sit in a paid room", () => {
    const scene = Scene.waiting().sit(GUEST, 1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: GUEST.id, code: "guests_free_only" }]);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
  });

  it("07 'Atslēgas': sit → leave → sit on the same seat takes two fees and returns one, each under its own entry id", () => {
    const scene = Scene.waiting().seat(ANNA, 1);
    const first = `${ROOM_ID}:e1:s1`;
    scene.leave(ANNA);
    expect(scene.effects[0]).toEqual({ kind: "refund", entryId: first, userId: ANNA.id, amount: FEE });
    scene.sit(ANNA, 1);
    expect(scene.effects[0]).toEqual({ kind: "debit", entryId: `${ROOM_ID}:e2:s1`, seat: 1, userId: ANNA.id, amount: FEE });
  });
});

describe("WAITING × the owner adds a bot (J3)", () => {
  it("the seat holds a bot; no money moves", () => {
    const scene = Scene.waiting().addBot(3);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "bot"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
  });

  it("the same as a human sitting: 4/4 → COUNTDOWN", () => {
    const scene = Scene.waiting().addBot(1).addBot(2).addBot(3);
    expect(scene.room.state).toBe("COUNTDOWN");
  });

  it("only the owner adds bots", () => {
    const scene = Scene.waiting().seat(ANNA, 1).addBot(2, ANNA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "not_owner" }]);
  });

  it("not on a seat someone holds", () => {
    const scene = Scene.waiting().sit(ANNA, 1).addBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "seat_taken" }]);
    scene.addBot(0);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "seat_taken" }]);
  });
});

describe("WAITING × the owner removes a bot", () => {
  it("the seat is free", () => {
    const scene = Scene.waiting().addBot(3).removeBot(3);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
  });

  it("only the owner removes bots", () => {
    const scene = Scene.waiting().addBot(3).seat(ANNA, 1).removeBot(3, ANNA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "not_owner" }]);
  });

  it("only a bot is removed", () => {
    const scene = Scene.waiting().seat(ANNA, 1).removeBot(1);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "not_a_bot" }]);
    scene.removeBot(2);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "not_a_bot" }]);
  });
});

describe("WAITING × a participant leaves", () => {
  it("the seat is free and the held fee refunded", () => {
    const scene = Scene.waiting().seat(ANNA, 1);
    const entryId = scene.entryAt(1);
    scene.leave(ANNA);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "refund", entryId, userId: ANNA.id, amount: FEE }, { kind: "changed" }]);
  });

  it("leaving while the fee is still being debited frees the seat now and refunds the fee when the debit settles", () => {
    const scene = Scene.waiting().sit(ANNA, 1);
    const entryId = scene.entryAt(1);
    scene.leave(ANNA);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
    scene.settle(entryId);
    expect(scene.effects).toEqual([{ kind: "refund", entryId, userId: ANNA.id, amount: FEE }]);
    scene.settle(entryId);
    expect(scene.effects).toEqual([]);
  });

  it("leaving while debiting, and the debit fails: nothing to refund", () => {
    const scene = Scene.waiting().sit(ANNA, 1);
    const entryId = scene.entryAt(1);
    scene.leave(ANNA).settle(entryId, false);
    expect(scene.effects).toEqual([]);
    scene.settle(entryId);
    expect(scene.effects).toEqual([]);
  });

  it("free room: the seat is free, no money moves", () => {
    const scene = Scene.waiting(0).sit(ANNA, 1).leave(ANNA);
    expect(scene.effects).toEqual([{ kind: "changed" }]);
  });

  it("someone not seated cannot leave", () => {
    const scene = Scene.waiting().leave(DORA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "not_seated" }]);
  });
});

describe("WAITING × a participant disconnects (J4, K1)", () => {
  it("as leaving: the seat is free at once and the fee refunded", () => {
    const scene = Scene.waiting().seat(ANNA, 1);
    const entryId = scene.entryAt(1);
    scene.disconnect(ANNA);
    expect(scene.seatKinds()).toEqual(["taken", "free", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "refund", entryId, userId: ANNA.id, amount: FEE }, { kind: "changed" }]);
  });

  it("someone not seated disconnecting changes nothing", () => {
    const scene = Scene.waiting();
    const before = scene.room;
    scene.disconnect(DORA).reconnect(DORA).reconnect(ANNA);
    expect(scene.effects).toEqual([]);
    expect(scene.room).toBe(before);
  });
});

describe("WAITING × the owner leaves", () => {
  it("CLOSED (owner_left), every held fee refunded, every debit in flight refunded when it settles", () => {
    const scene = Scene.waiting().seat(ANNA, 1).sit(BEN, 2);
    const owner = scene.entryAt(0);
    const anna = scene.entryAt(1);
    const ben = scene.entryAt(2);
    scene.leave(OWNER);
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_left" });
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: owner, userId: OWNER.id, amount: FEE },
      { kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE },
      { kind: "timer", at: null },
      { kind: "closed", reason: "owner_left" }
    ]);
    scene.settle(ben);
    expect(scene.effects).toEqual([{ kind: "refund", entryId: ben, userId: BEN.id, amount: FEE }, { kind: "forget" }]);
  });

  it("free room: CLOSED, nothing to refund, forgotten at once", () => {
    const scene = Scene.waiting(0).sit(ANNA, 1).leave(OWNER);
    expect(scene.effects).toEqual([{ kind: "timer", at: null }, { kind: "closed", reason: "owner_left" }, { kind: "forget" }]);
  });
});

describe("WAITING × the owner disconnects (J4, K2)", () => {
  it("the room waits 10 s, then CLOSED (owner_gone) with every fee refunded", () => {
    const scene = Scene.waiting().seat(ANNA, 1);
    const owner = scene.entryAt(0);
    const anna = scene.entryAt(1);
    scene.after(1_000).disconnect(OWNER);
    expect(scene.seatKinds()).toEqual(["taken", "taken", "free", "free"]);
    expect(scene.effects).toEqual([{ kind: "timer", at: T0 + 11_000 }, { kind: "changed" }]);
    scene.after(9_999).timer();
    expect(scene.room.state).toBe("WAITING");
    expect(scene.effects).toEqual([]);
    scene.after(1).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "owner_gone" });
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: owner, userId: OWNER.id, amount: FEE },
      { kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE },
      { kind: "timer", at: null },
      { kind: "closed", reason: "owner_gone" },
      { kind: "forget" }
    ]);
  });

  it("the owner back within 10 s: everything goes on", () => {
    const scene = Scene.waiting().disconnect(OWNER).after(5_000).reconnect(OWNER);
    expect(scene.effects).toEqual([{ kind: "timer", at: T0 + HOUR }, { kind: "changed" }]);
    scene.after(5_000).timer();
    expect(scene.room.state).toBe("WAITING");
  });

  it("a second disconnect does not move the 10 s", () => {
    const scene = Scene.waiting().disconnect(OWNER).after(3_000).disconnect(OWNER);
    expect(scene.effects).toEqual([]);
    expect(scene.room).toMatchObject({ ownerGoneAt: T0 + 10_000 });
  });
});

describe("WAITING × the other events of the table (—)", () => {
  it("no countdown to end: a timer before any deadline does nothing", () => {
    const scene = Scene.waiting().seat(ANNA, 1);
    const before = scene.room;
    scene.after(10_000).timer();
    expect(scene.effects).toEqual([]);
    expect(scene.room).toBe(before);
  });

  it("'Play again' is refused", () => {
    const scene = Scene.waiting().playAgain();
    expect(scene.effects).toEqual([{ kind: "reject", playerId: OWNER.id, code: "wrong_state" }]);
  });

  it("a match ending is ignored", () => {
    const scene = Scene.waiting();
    const before = scene.room;
    scene.end([0, 1, 2, 3], `${ROOM_ID}:m0`);
    expect(scene.effects).toEqual([]);
    expect(scene.room).toBe(before);
  });

  it("30 s without a decision means nothing here", () => {
    const scene = Scene.waiting().after(30_000).timer();
    expect(scene.room.state).toBe("WAITING");
  });
});

describe("K13: WAITING for 1 h", () => {
  it("CLOSED (expired), every fee refunded", () => {
    const scene = Scene.waiting().seat(ANNA, 1);
    const owner = scene.entryAt(0);
    const anna = scene.entryAt(1);
    scene.after(HOUR - 1).timer();
    expect(scene.room.state).toBe("WAITING");
    scene.after(1).timer();
    expect(scene.room).toMatchObject({ state: "CLOSED", reason: "expired" });
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: owner, userId: OWNER.id, amount: FEE },
      { kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE },
      { kind: "timer", at: null },
      { kind: "closed", reason: "expired" },
      { kind: "forget" }
    ]);
  });
});

describe("K9: a debit that settles after the room closed", () => {
  it("is refunded; one that fails is not; a closed room refuses commands and ignores signals", () => {
    const scene = Scene.waiting().sit(ANNA, 1).sit(BEN, 2);
    const anna = scene.entryAt(1);
    const ben = scene.entryAt(2);
    const owner = scene.entryAt(0);
    scene.close("admin");
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: owner, userId: OWNER.id, amount: FEE },
      { kind: "timer", at: null },
      { kind: "closed", reason: "admin" }
    ]);
    const closed = scene.room;
    scene.sit(DORA, 3);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: DORA.id, code: "wrong_state" }]);
    scene.leave(ANNA);
    expect(scene.effects).toEqual([{ kind: "reject", playerId: ANNA.id, code: "wrong_state" }]);
    scene.timer().disconnect(ANNA).reconnect(ANNA).close("maintenance").end([0, 1, 2, 3]);
    expect(scene.effects).toEqual([]);
    expect(scene.room).toBe(closed);
    scene.settle(ben, false);
    expect(scene.effects).toEqual([]);
    scene.settle(anna);
    expect(scene.effects).toEqual([{ kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE }, { kind: "forget" }]);
    scene.settle(anna);
    expect(scene.effects).toEqual([]);
  });
});

describe("CLOSE (admin J25 / maintenance J22) while WAITING", () => {
  it("K10/K11: every held fee refunded, the room closed with that reason", () => {
    const scene = Scene.waiting().seat(ANNA, 1);
    const owner = scene.entryAt(0);
    const anna = scene.entryAt(1);
    scene.close("maintenance");
    expect(scene.effects).toEqual([
      { kind: "refund", entryId: owner, userId: OWNER.id, amount: FEE },
      { kind: "refund", entryId: anna, userId: ANNA.id, amount: FEE },
      { kind: "timer", at: null },
      { kind: "closed", reason: "maintenance" },
      { kind: "forget" }
    ]);
  });
});
