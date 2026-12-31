import { botLoadout, type PublicLoadout } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { LIST_COALESCE_MS } from "../../src/classic/ClassicRooms.js";
import { type Client, ClassicWorld, START_COINS } from "./classicWorld.js";
import { publicKeyOf } from "../cup/keys.js";

/**
 * Classic rooms as their players meet them: over sockets, through the real
 * gateway. The test of design 04, row 6b, first: five sockets, a spectator
 * that sees every change, a seat that is never taken without a message, a
 * message sent twice that never charges twice.
 */

const FEE = 100;

/** The room bodies a client was sent, in order: what it saw of the room's life. */
const bodies = (client: Client): string[] => client.rooms().map((message) => JSON.stringify(message.room));

/** Everyone at the table and the spectator end up with the same picture, and each knows their own seat. */
function allSeeTheSame(spectator: Client, people: readonly Client[]): void {
  const truth = spectator.room()!.room;
  for (const person of people) {
    const last = person.room()!;
    expect(last.room, `${person.userId} sees the room as the spectator does`).toEqual(truth);
    const named = truth.seats.findIndex((seat) => seat.kind === "human" && seat.name === person.userId);
    expect(last.you, `${person.userId} is told their own seat`).toBe(named === -1 ? null : named);
  }
}

describe("five sockets at one paid room (design 04, row 6b)", () => {
  it("a spectator sees every change; a seat is never taken without a message; a message sent twice never charges twice", async () => {
    const world = new ClassicWorld();
    const [ann, ben, cid, dan, eve] = await world.connectAll(["ann", "ben", "cid", "dan", "eve"]);
    const roomId = await world.roomOf(ann!, FEE);
    // eve only watches; the others open the room's table as a client does before taking a seat.
    for (const client of [eve!, ben!, cid!, dan!]) client.view(roomId);
    await world.settle();
    const annSawBefore = ann!.rooms().length - 1;

    // Two click the same seat while the first one's fee is still being taken.
    world.memory.holdDebits = true;
    ben!.sit(roomId, 1);
    ben!.sit(roomId, 1);
    cid!.sit(roomId, 1);
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    expect(eve!.room()!.room.seats[1]).toMatchObject({ kind: "human", name: "ben", pending: true });
    expect(cid!.errors()).toEqual(["seat_taken"]);
    expect(cid!.classic().at(-1)).toEqual({ type: "CLASSIC_ERROR", code: "seat_taken", roomId });
    expect(ben!.errors()).toEqual(["already_seated"]);
    expect(cid!.room()!.you).toBeNull();
    world.memory.release();
    await world.settle();
    expect(eve!.room()!.room.seats[1]).toMatchObject({ kind: "human", name: "ben", pending: false });

    // The loser sits elsewhere; dan cannot pay and is told, and sees the seat free again.
    cid!.sit(roomId, 2);
    world.memory.balances.set("dan", FEE - 1);
    dan!.sit(roomId, 3);
    await world.settle();
    expect(dan!.errors()).toEqual(["insufficient_coins"]);
    expect(dan!.room()).toMatchObject({ you: null });
    expect(dan!.room()!.room.seats[3]).toEqual({ kind: "free" });
    allSeeTheSame(eve!, [ann!, ben!, cid!, dan!]);

    // ben leaves, twice: one refund. He sits again: a new fee under a new key.
    ben!.leave(roomId);
    ben!.leave(roomId);
    await world.settle();
    expect(ben!.errors()).toEqual(["already_seated", "not_seated"]);
    expect(ben!.room()).toMatchObject({ you: null });
    ben!.sit(roomId, 1);
    await world.settle();
    expect(world.memory.balance("ben")).toBe(START_COINS - FEE);
    expect(world.memory.count("classic_entry")).toBe(4);
    expect(world.memory.count("classic_refund")).toBe(1);

    // dan gets the coins and fills the table: the countdown runs; the owner leaves: everyone is told, everyone is refunded.
    world.memory.balances.set("dan", START_COINS);
    dan!.sit(roomId, 3);
    await world.settle();
    expect(eve!.room()!.room.state).toBe("COUNTDOWN");
    allSeeTheSame(eve!, [ann!, ben!, cid!, dan!]);
    ann!.leave(roomId);
    ann!.leave(roomId);
    await world.settle();

    for (const client of [ann!, ben!, cid!, dan!, eve!]) {
      expect(client.closures(), client.userId).toEqual([{ type: "CLASSIC_ROOM_CLOSED", roomId, reason: "owner_left" }]);
    }
    for (const userId of ["ann", "ben", "cid", "dan"]) {
      expect(world.memory.balance(userId), userId).toBe(START_COINS);
    }
    expect(world.memory.balanced()).toEqual({ fees: 5 * FEE, out: 5 * FEE });
    // The spectator was shown every change the owner was, from the moment it started watching.
    expect(bodies(eve!)).toEqual(bodies(ann!).slice(annSawBefore));
    expect(bodies(eve!).length).toBeGreaterThanOrEqual(10);
    // The room is gone: its owner may open another.
    ann!.create(100, 0);
    await world.settle();
    expect(ann!.room()).toMatchObject({ you: 0, room: { state: "WAITING" } });
    expect(ann!.roomId()).not.toBe(roomId);
  });
});

describe("one seat per person, one room per owner, one game at a time", () => {
  it("a person seated in one room cannot sit in another, nor create one", async () => {
    const world = new ClassicWorld();
    const [ann, ben, cid] = await world.connectAll(["ann", "ben", "cid"]);
    const first = await world.roomOf(ann!, 0);
    const second = await world.roomOf(ben!, 0);
    cid!.sit(first, 1);
    await world.settle();

    cid!.sit(second, 1);
    cid!.create();
    await world.settle();

    expect(cid!.errors()).toEqual(["already_seated", "already_seated"]);
    expect(cid!.room()).toMatchObject({ you: 1, room: { id: first } });
  });

  it("an owner of an open room cannot open another, even after leaving its match", async () => {
    const world = new ClassicWorld();
    const [ann, ben, cid, dan] = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await world.roomOf(ann!, 0);
    for (const [client, seat] of [[ben!, 1], [cid!, 2], [dan!, 3]] as const) client.sit(roomId, seat);
    await world.settle();
    await world.advance(10_000);
    ann!.leave(roomId);
    await world.settle();

    ann!.create();
    await world.settle();

    expect(ann!.errors()).toEqual(["has_open_room"]);
  });

  it("J19: whoever plays in an MP room or a cup match can neither create nor sit", async () => {
    const world = new ClassicWorld();
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, 0);
    world.busy.add("ben");

    ben!.create();
    ben!.sit(roomId, 1);
    await world.settle();

    expect(ben!.errors()).toEqual(["busy_elsewhere", "busy_elsewhere"]);
    expect(world.memory.count("classic_entry")).toBe(0);
  });

  it("J20: a guest sits in a free room, never in a paid one, and creates none; a guest is never an account", async () => {
    const world = new ClassicWorld();
    const ann = await world.connect("ann");
    const guest = await world.connect(undefined);
    const free = await world.roomOf(ann, 0);

    guest.create(100, 0);
    guest.sit(free, 2);
    await world.settle();

    expect(guest.errors()).toEqual(["guests_cannot_create"]);
    expect(guest.room()).toMatchObject({ you: 2 });
    expect(guest.room()!.room.seats[2]).toMatchObject({ kind: "human", avatar: null, name: expect.stringMatching(/^#/) });

    const paidOwner = await world.connect("ben");
    const paid = await world.roomOf(paidOwner, FEE);
    guest.leave(free);
    guest.sit(paid, 1);
    await world.settle();
    expect(guest.errors()).toEqual(["guests_cannot_create", "guests_free_only"]);
  });
});

describe("coming and going", () => {
  it("a SIT from someone whose last connection goes before the room gets to it takes no seat and no fee", async () => {
    const world = new ClassicWorld();
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, FEE);

    ben!.sit(roomId, 1);
    ben!.drop();
    await world.settle();

    expect(ann!.room()!.room.seats[1]).toEqual({ kind: "free" });
    expect(world.memory.count("classic_entry")).toBe(1);
  });

  it("a viewer who stops viewing, views another room or goes is sent no more of the room", async () => {
    const world = new ClassicWorld();
    const [ann, ben, eve, fay, gus, hal] = await world.connectAll(["ann", "ben", "eve", "fay", "gus", "hal"]);
    const roomId = await world.roomOf(ann!, 0);
    const other = await world.roomOf(ben!, 0);
    for (const viewer of [eve!, fay!, gus!, hal!]) viewer.view(roomId);
    await world.settle();
    eve!.say({ type: "CLASSIC_UNVIEW" });
    fay!.view(other);
    gus!.drop();
    await world.settle();
    const seen = [eve!, fay!, gus!].map((viewer) => viewer.rooms().length);

    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 1 });
    await world.settle();

    expect([eve!, fay!, gus!].map((viewer) => viewer.rooms().length)).toEqual(seen);
    expect(fay!.room()!.room.id).toBe(other);
    // The one who still views is still sent every change.
    expect(hal!.room()!.room.seats[1]).toEqual({ kind: "bot", loadout: botLoadout(roomId, 1, "middle") });
  });

  it("K1: a person who disconnects before a match frees their seat and gets the fee back; the others see it", async () => {
    const world = new ClassicWorld();
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, FEE);
    ben!.sit(roomId, 1);
    await world.settle();

    ben!.drop();
    await world.settle();

    expect(ann!.room()!.room.seats[1]).toEqual({ kind: "free" });
    expect(world.memory.balance("ben")).toBe(START_COINS);
  });

  it("a person with two tabs keeps the seat when one closes, and loses it with the last", async () => {
    const world = new ClassicWorld();
    const ann = await world.connect("ann");
    const benHome = await world.connect("ben");
    const benPhone = await world.connect("ben");
    const roomId = await world.roomOf(ann, FEE);
    benHome.sit(roomId, 1);
    await world.settle();
    expect(benPhone.room()).toMatchObject({ you: 1 });

    benHome.drop();
    await world.settle();
    expect(ann.room()!.room.seats[1]).toMatchObject({ kind: "human", name: "ben" });

    benPhone.drop();
    await world.settle();
    expect(ann.room()!.room.seats[1]).toEqual({ kind: "free" });
  });

  it("a seated person who comes back is sent their room at once, before they ask for anything", async () => {
    const world = new ClassicWorld();
    const ann = await world.connect("ann");
    const roomId = await world.roomOf(ann, 0);
    const again = await world.connect("ann");

    expect(again.rooms()).toHaveLength(1);
    expect(again.room()).toMatchObject({ you: 0, room: { id: roomId } });
  });

  it("the owner back within 10 s keeps the room, even with a command in the same instant as the reconnect", async () => {
    const world = new ClassicWorld();
    const ann = await world.connect("ann");
    const roomId = await world.roomOf(ann, 0);
    ann.drop();
    await world.settle();
    await world.advance(9_000);

    const back = await world.connect("ann", { inPlaceOf: ann });
    back.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 1 });
    await world.advance(5_000);

    expect(back.closures()).toEqual([]);
    expect(back.room()!.room).toMatchObject({ state: "WAITING", seats: [{ kind: "human" }, { kind: "bot" }, { kind: "free" }, { kind: "free" }] });
    expect(back.room()!.room).not.toHaveProperty("ownerAwayUntil");
  });

  it("K2: an owner away for 10 s closes the room, and everyone is refunded", async () => {
    const world = new ClassicWorld();
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, FEE);
    ben!.sit(roomId, 1);
    await world.settle();

    ann!.drop();
    await world.settle();
    expect(ben!.room()!.room.ownerAwayUntil).toBe(world.clock.now() + 10_000);
    await world.advance(10_000);

    expect(ben!.closures()).toEqual([{ type: "CLASSIC_ROOM_CLOSED", roomId, reason: "owner_gone" }]);
    expect(world.memory.balance("ann")).toBe(START_COINS);
    expect(world.memory.balance("ben")).toBe(START_COINS);
    expect(world.rooms.isLive(roomId)).toBe(false);
  });
});

describe("a match, its money and its end", () => {
  async function fullTable(world: ClassicWorld, fee = FEE) {
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await world.roomOf(people[0]!, fee);
    people.slice(1).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();
    return { people, roomId };
  }

  it("the countdown ends: the fees become the bank and the table is started with the four", async () => {
    const world = new ClassicWorld();
    const { people, roomId } = await fullTable(world);

    await world.advance(10_000);

    expect(world.memory.begun).toEqual([
      { matchId: `${roomId}:m1`, roomId, rules: "classic", seed: "seed", target: 100, fee: FEE, pot: 4 * FEE, entryIds: [0, 1, 2, 3].map((seat) => `${roomId}:e${seat}:s${seat}`) }
    ]);
    expect(world.matches.started).toEqual([
      { roomId, matchId: `${roomId}:m1`, rules: "classic", seed: "seed", target: 100, players: ["ann", "ben", "cid", "dan"].map((playerId) => ({ kind: "human", playerId, registered: true })) }
    ]);
    expect(people[3]!.room()!.room).toMatchObject({ state: "PLAYING", pot: 4 * FEE });
  });

  it("the match ends: the winners are paid once, a leaver's fee stays in the bank, the books balance", async () => {
    const world = new ClassicWorld();
    const { people, roomId } = await fullTable(world);
    await world.advance(10_000);
    people[3]!.leave(roomId);
    people[2]!.drop();
    await world.settle();
    expect(world.matches.calls).toEqual([`bot ${roomId}:m1 3`, `autopilot ${roomId}:m1 2 on`]);

    world.rooms.matchEnded(roomId, `${roomId}:m1`, [1, 0, 2, 3]);
    world.rooms.matchEnded(roomId, `${roomId}:m1`, [1, 0, 2, 3]);
    await world.settle();

    expect(world.memory.balance("ben")).toBe(START_COINS - FEE + 280);
    expect(world.memory.balance("ann")).toBe(START_COINS - FEE + 120);
    expect(world.memory.balance("dan")).toBe(START_COINS - FEE);
    expect(world.memory.count("classic_payout")).toBe(2);
    expect(world.memory.settled).toHaveLength(1);
    expect(world.memory.balanced()).toEqual({ fees: 4 * FEE, out: 4 * FEE });
    expect(world.logged).toContain(`[classic] match ${roomId}:m1 ended (paid 400, burned 0)`);
    expect(people[0]!.room()!.room).toMatchObject({ state: "RESULT", seats: [{ kind: "human" }, { kind: "human" }, { kind: "free" }, { kind: "free" }] });
  });

  it("Play again twice: one new fee each; the rematch starts after 20 s", async () => {
    const world = new ClassicWorld();
    const { people, roomId } = await fullTable(world);
    await world.advance(10_000);
    world.rooms.matchEnded(roomId, `${roomId}:m1`, [0, 1, 2, 3]);
    await world.settle();

    people[0]!.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    people[0]!.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    await world.settle();

    expect(people[0]!.errors()).toEqual(["wrong_state"]);
    expect(world.memory.count("classic_entry")).toBe(8);
    expect(people[1]!.room()!.room.state).toBe("REMATCH");
    await world.advance(20_000);
    expect(world.matches.started).toHaveLength(2);
  });

  it("an admin closes a room mid-match: the match is cancelled, the fees of those seated come back, a leaver's burns", async () => {
    const world = new ClassicWorld();
    const { people, roomId } = await fullTable(world);
    await world.advance(10_000);
    people[3]!.leave(roomId);
    await world.settle();

    world.rooms.close(roomId, "admin");
    await world.settle();

    expect(people[1]!.closures()).toEqual([{ type: "CLASSIC_ROOM_CLOSED", roomId, reason: "admin" }]);
    expect(world.matches.calls).toContain(`cancel ${roomId}:m1`);
    expect(world.memory.cancelled).toEqual([{ matchId: `${roomId}:m1`, forfeited: [`${roomId}:e3:s3`], burned: FEE }]);
    expect(world.memory.balance("ann")).toBe(START_COINS);
    expect(world.memory.balance("dan")).toBe(START_COINS - FEE);
    expect(world.memory.balanced()).toEqual({ fees: 4 * FEE, out: 4 * FEE });
  });

  it("a deploy (stop) closes every room for maintenance and returns every fee before it ends, a debit under way included", async () => {
    const world = new ClassicWorld();
    const { people, roomId } = await fullTable(world);
    const other = await world.connect("eve");
    const second = await world.roomOf(other, FEE);
    const late = await world.connect("fay");
    world.memory.holdDebits = true;
    late.sit(second, 1);
    await Promise.resolve();
    setTimeout(() => world.memory.release(), 0);

    await world.rooms.stop();

    expect(people[0]!.closures()).toEqual([{ type: "CLASSIC_ROOM_CLOSED", roomId, reason: "maintenance" }]);
    expect(late.closures()).toEqual([{ type: "CLASSIC_ROOM_CLOSED", roomId: second, reason: "maintenance" }]);
    for (const userId of ["ann", "ben", "cid", "dan", "eve", "fay"]) expect(world.memory.balance(userId), userId).toBe(START_COINS);
    expect(world.rooms.isLive(roomId) || world.rooms.isLive(second)).toBe(false);
  });
});

describe("what the server says to a room", () => {
  it("a match end for a room that is not there, or with standings that are not a ranking, changes nothing", async () => {
    const world = new ClassicWorld();
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await world.roomOf(people[0]!, FEE);
    people.slice(1).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();
    await world.advance(10_000);

    world.rooms.matchEnded("no-such-room", `${roomId}:m1`, [0, 1, 2, 3]);
    world.rooms.matchEnded(roomId, `${roomId}:m1`, [0, 0, 1, 2]);
    world.rooms.close("no-such-room", "admin");
    await world.settle();

    expect(people[0]!.room()!.room.state).toBe("PLAYING");
    expect(world.memory.count("classic_payout")).toBe(0);
  });

  it("a table that fails to start is logged, and the rest of the change still reaches everyone", async () => {
    const world = new ClassicWorld();
    world.matches.start = () => {
      throw new TypeError("no table");
    };
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await world.roomOf(people[0]!, 0);
    people.slice(1).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();

    await world.advance(10_000);

    expect(world.logged).toContain(`[classic] room ${roomId}: begin failed (TypeError)`);
    expect(people.map((client) => client.room()!.room.state)).toEqual(["PLAYING", "PLAYING", "PLAYING", "PLAYING"]);
  });

  it("a closed room still waiting for a fee to settle is neither shown nor listed, and the fee comes back", async () => {
    const world = new ClassicWorld();
    const [ann, ben, eve] = await world.connectAll(["ann", "ben", "eve"]);
    const roomId = await world.roomOf(ann!, FEE);
    world.memory.holdDebits = true;
    ben!.sit(roomId, 1);
    await Promise.resolve();
    ann!.leave(roomId);
    await new Promise((resolve) => setImmediate(resolve));
    expect(world.rooms.isLive(roomId)).toBe(true);

    eve!.view(roomId);
    eve!.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    expect(eve!.errors()).toEqual(["room_not_found"]);
    expect(eve!.lists().at(-1)!.rooms).toEqual([]);

    world.memory.release();
    await world.settle();
    expect(world.rooms.isLive(roomId)).toBe(false);
    expect(world.memory.balance("ben")).toBe(START_COINS);
  });
});

describe("the order of things in one instant", () => {
  it("a Leave queued before the countdown's wake-up wins: the seat is freed and the fee returned, no match starts", async () => {
    const world = new ClassicWorld();
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await world.roomOf(people[0]!, FEE);
    people.slice(1).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();
    await world.advance(9_999);

    people[3]!.leave(roomId);
    world.clock.advance(1);
    await world.settle();

    expect(world.matches.started).toEqual([]);
    expect(people[0]!.room()!.room.state).toBe("WAITING");
    expect(world.memory.balance("dan")).toBe(START_COINS);
  });

  it("a Leave queued after the countdown's wake-up is a leave from the match: the fee stays in the bank", async () => {
    const world = new ClassicWorld();
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await world.roomOf(people[0]!, FEE);
    people.slice(1).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();

    world.clock.advance(10_000);
    people[3]!.leave(roomId);
    await world.settle();

    expect(world.matches.started).toHaveLength(1);
    expect(world.memory.forfeited).toEqual([`${roomId}:e3:s3`]);
    expect(people[0]!.room()!.room.seats[3]).toEqual({ kind: "leaverBot", loadout: botLoadout(roomId, 3, "middle") });
  });
});

describe("a Leave pressed while the link was lost, and said once it is back", () => {
  /** ann's room with ben, cid and dan in it, everyone's fee held, its countdown not over yet. */
  async function countingDown() {
    const world = new ClassicWorld();
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const roomId = await world.roomOf(people[0]!, FEE);
    people.slice(1).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();
    return { world, roomId, ann: people[0]!, dan: people[3]! };
  }

  async function playing() {
    const table = await countingDown();
    await table.world.advance(10_000);
    return { ...table, matchId: `${table.roomId}:m1` };
  }

  /** The match ends with dan first. What each was paid, and that no coin was made or lost. */
  async function endWithDanFirst(world: ClassicWorld, roomId: string, matchId: string) {
    world.rooms.matchEnded(roomId, matchId, [3, 0, 1, 2]);
    await world.settle();
    expect(world.memory.balanced()).toEqual({ fees: 4 * FEE, out: 4 * FEE });
    return ["ann", "ben", "cid", "dan"].map((userId) => world.memory.balance(userId) - START_COINS);
  }

  it("in the match it was pressed in is a leave like any other: the fee stays in the pot, once, and a bot plays on", async () => {
    const { world, roomId, matchId, ann, dan } = await playing();
    dan.drop();
    await world.settle();
    expect(ann.room()!.room.seats[3]).toMatchObject({ kind: "human", away: true });

    const back = await world.connect("dan", { inPlaceOf: dan });
    back.leave(roomId, matchId);
    back.leave(roomId, matchId);
    await world.settle();

    expect(ann.room()!.room.seats[3]).toMatchObject({ kind: "leaverBot" });
    expect(back.room()!.you).toBeNull();
    expect(back.errors()).toEqual(["not_seated"]);
    expect(world.memory.forfeited).toEqual([`${roomId}:e3:s3`]);
    expect(await endWithDanFirst(world, roomId, matchId)).toEqual([180, 20, -FEE, -FEE]);
  });

  it("is taken too when the server had not noticed yet that the link was lost", async () => {
    const { world, roomId, matchId, ann, dan } = await playing();
    const back = await world.connect("dan", { inPlaceOf: dan });
    back.leave(roomId, matchId);
    await world.settle();
    expect(ann.room()!.room.seats[3]).toMatchObject({ kind: "leaverBot" });
  });

  it("before a match gives the fee back once, whether or not the server had freed the seat by itself", async () => {
    for (const noticed of [true, false]) {
      const { world, roomId, ann, dan } = await countingDown();
      if (noticed) dan.drop();
      await world.settle();
      const back = await world.connect("dan", { inPlaceOf: dan });
      back.leave(roomId, null);
      await world.settle();
      expect(ann.room()!.room, `noticed: ${noticed}`).toMatchObject({ state: "WAITING", seats: [{}, {}, {}, { kind: "free" }] });
      expect(world.memory.balance("dan")).toBe(START_COINS);
      expect(world.memory.count("classic_refund")).toBe(1);
    }
  });

  it("by the owner within their 10 s closes the room, and everyone has their fee back", async () => {
    const { world, roomId, ann, dan } = await countingDown();
    ann.drop();
    await world.settle();
    await world.advance(3_000);
    const back = await world.connect("ann", { inPlaceOf: ann });
    back.leave(roomId, null);
    await world.settle();
    for (const client of [back, dan]) expect(client.closures()).toEqual([{ type: "CLASSIC_ROOM_CLOSED", roomId, reason: "owner_left" }]);
    for (const userId of ["ann", "ben", "cid", "dan"]) expect(world.memory.balance(userId), userId).toBe(START_COINS);
  });

  it("does not cost the fee of a match that began after it was pressed: the seat is kept and shown", async () => {
    const { world, roomId, ann, dan } = await countingDown();
    await world.advance(5_000);
    // The owner is away for less than their 10 s, and the countdown ends meanwhile.
    ann.drop();
    await world.settle();
    await world.advance(5_000);
    const back = await world.connect("ann", { inPlaceOf: ann });
    back.leave(roomId, null);
    await world.settle();

    expect(back.classic().slice(-2)).toMatchObject([{ type: "CLASSIC_ERROR", code: "wrong_state", roomId }, { type: "CLASSIC_ROOM", you: 0, room: { state: "PLAYING" } }]);
    expect(dan.room()!.room.seats[0]).toMatchObject({ kind: "human", away: false });
    expect(world.memory.forfeited).toEqual([]);
    expect(await endWithDanFirst(world, roomId, `${roomId}:m1`)).toEqual([20, -FEE, -FEE, 180]);
  });

  it("does not take the seat from the same person who plays on another device, and that device hears nothing of it", async () => {
    const { world, roomId, matchId, ann, dan } = await playing();
    dan.drop();
    await world.settle();
    const laptop = await world.connect("dan");
    await world.settle();
    const heard = laptop.classic().length;
    const phone = await world.connect("dan", { inPlaceOf: dan });
    phone.leave(roomId, matchId);
    await world.settle();

    expect(phone.classic().slice(-2)).toMatchObject([{ type: "CLASSIC_ERROR", code: "wrong_state", roomId }, { type: "CLASSIC_ROOM", you: 3 }]);
    expect(laptop.classic()).toHaveLength(heard);
    expect(ann.room()!.room.seats[3]).toMatchObject({ kind: "human", away: false });
    expect(await endWithDanFirst(world, roomId, matchId)).toEqual([20, -FEE, -FEE, 180]);

    // Pressed there with the link open, it leaves for both.
    phone.leave(roomId);
    await world.settle();
    expect(laptop.room()!.you).toBeNull();
  });

  it("whose link goes again before the room gets to it changes nothing: the page says it anew", async () => {
    const { world, roomId, matchId, ann, dan } = await playing();
    dan.drop();
    const back = await world.connect("dan", { inPlaceOf: dan });
    back.leave(roomId, matchId);
    back.drop();
    await world.settle();
    expect(ann.room()!.room.seats[3]).toMatchObject({ kind: "human", away: true });
    expect(world.logged.filter((line) => line.includes("failed"))).toEqual([]);
  });

  it("of a room that is gone is refused, as any command about one", async () => {
    const world = new ClassicWorld();
    const ann = await world.connect("ann");
    ann.leave("no-such-room", null);
    await world.settle();
    expect(ann.classic()).toEqual([{ type: "CLASSIC_ERROR", code: "room_not_found", roomId: "no-such-room" }]);
  });
});

describe("what people wear", () => {
  const STEEL: PublicLoadout = { frame: "frame.brushed-steel" };
  const GOLD: PublicLoadout = { frame: "frame.gold-casino" };

  /** A world where each account wears what `worn` says, and `wear` changes it as the store does. */
  function dressed(start: Record<string, PublicLoadout> = {}) {
    const worn = new Map(Object.entries(start));
    const world = new ClassicWorld({ looks: async (userId) => worn.get(userId) ?? {} });
    const wear = async (userId: string, look: PublicLoadout): Promise<void> => {
      worn.set(userId, look);
      await world.gateway.refreshLoadout(userId);
      await world.settle();
    };
    /** Lets the looks read at sign-in arrive: a sign-in does not wait for them. */
    const read = async (): Promise<void> => {
      await new Promise((resolve) => setImmediate(resolve));
      await world.settle();
    };
    return { world, wear, read };
  }

  /** What the person in the seat wears, as this client was last told. */
  function lookAt(client: Client, seat: number): PublicLoadout | undefined {
    const shown = client.room()!.room.seats[seat]!;
    return shown.kind === "human" ? shown.loadout : undefined;
  }

  it("the seated and a spectator see the same looks; a guest has none, and the list of rooms carries none", async () => {
    const { world, read } = dressed({ ann: STEEL, ben: GOLD });
    const [ann, ben, eve] = await world.connectAll(["ann", "ben", "eve"]);
    const guest = await world.connect(undefined);
    await read();
    eve!.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    const roomId = await world.roomOf(ann!, 0);
    eve!.view(roomId);
    ben!.sit(roomId, 1);
    guest.sit(roomId, 2);
    await world.advance(LIST_COALESCE_MS);

    expect([0, 1, 2].map((seat) => lookAt(eve!, seat))).toEqual([STEEL, GOLD, undefined]);
    for (const person of [ann!, ben!, guest]) expect(person.room()!.room).toEqual(eve!.room()!.room);
    expect(eve!.lists().at(-1)!.rooms).toHaveLength(1);
    expect(JSON.stringify(eve!.lists())).not.toContain("loadout");
  });

  it("a look changed in a match reaches everyone in the room once, and nothing else of the match moves", async () => {
    const { world, wear, read } = dressed({ ann: STEEL });
    const people = await world.connectAll(["ann", "ben", "cid", "dan", "eve"]);
    const [ann, ben, , , eve] = people;
    // A second tab of the same account is not a second change.
    const annAtHome = await world.connect("ann");
    await read();
    const roomId = await world.roomOf(ann!, FEE);
    people.slice(1, 4).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    eve!.view(roomId);
    await world.settle();
    await world.advance(10_000);
    const before = eve!.room()!.room;
    const everyone = [...people, annAtHome];
    const sent = everyone.map((client) => client.frames.length);
    const wakesAt = world.clock.nextFireAt();
    const calls = [...world.matches.calls];

    await wear("ann", GOLD);

    expect(before.state).toBe("PLAYING");
    for (const [at, client] of everyone.entries()) {
      expect(client.types().slice(sent[at]), client.id).toEqual(["CLASSIC_ROOM"]);
      expect(lookAt(client, 0)).toEqual(GOLD);
    }
    expect(eve!.room()!.room).toEqual({ ...before, seats: [{ ...before.seats[0], loadout: GOLD }, ...before.seats.slice(1)] });
    expect(world.clock.nextFireAt()).toBe(wakesAt);
    expect(world.matches.calls).toEqual(calls);

    // Taken off again.
    await wear("ann", {});
    expect(lookAt(ben!, 0)).toEqual({});
  });

  it("a look read only after the person sat down reaches the room then", async () => {
    const { world, wear } = dressed();
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, 0);
    ben!.sit(roomId, 1);
    await world.settle();
    expect(lookAt(ann!, 1)).toBeUndefined();

    await wear("ben", STEEL);

    expect(lookAt(ann!, 1)).toEqual(STEEL);
  });

  it("a look read while the request for a seat waits its turn is on the seat once it is taken", async () => {
    const { world, wear } = dressed();
    const [ann, ben, cid] = await world.connectAll(["ann", "ben", "cid"]);
    const roomId = await world.roomOf(ann!, FEE);
    cid!.sit(roomId, 2);
    await world.settle();
    // The room is busy paying cid back while ben asks for a seat.
    let paid: () => void = () => undefined;
    world.memory.refund = () => new Promise<void>((resolve) => (paid = resolve));
    cid!.leave(roomId);
    ben!.sit(roomId, 1);
    await new Promise((resolve) => setImmediate(resolve));
    const dressing = wear("ben", STEEL);
    await new Promise((resolve) => setImmediate(resolve));
    paid();
    await dressing;

    expect(lookAt(ann!, 1)).toEqual(STEEL);
  });

  it("a look changed while the person was away from their match is shown when they come back", async () => {
    const { world, wear, read } = dressed({ ben: STEEL });
    const people = await world.connectAll(["ann", "ben", "cid", "dan"]);
    const [ann, ben] = people;
    await read();
    const roomId = await world.roomOf(ann!, FEE);
    people.slice(1).forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    await world.settle();
    await world.advance(10_000);
    ben!.drop();
    await world.settle();
    expect(lookAt(ann!, 1)).toEqual(STEEL);

    await wear("ben", GOLD);
    await world.connect("ben", { inPlaceOf: ben! });
    await read();
    expect(lookAt(ann!, 1)).toEqual(GOLD);

    // From another device, whose look is not read yet as it is handed over: the seat never loses its look meanwhile.
    const seen = ann!.rooms().length;
    await world.connect("ben");
    await read();
    expect(ann!.rooms().slice(seen).map((message) => message.room.seats[1])).not.toContainEqual(expect.not.objectContaining({ loadout: GOLD }));
    expect(lookAt(ann!, 1)).toEqual(GOLD);
  });
});

describe.each(["classic", "fives"] as const)("a person who takes another name and picture (%s)", (rules) => {
  const NEW = { name: "ann the second", avatar: "avatar-07", publicKey: publicKeyOf("ann") };

  function renaming() {
    const usernames = new Map<string, string>();
    const avatars = new Map<string, string>();
    const world = new ClassicWorld({ usernames, avatars, fives: true });
    /** As after a rename by themselves or by an admin: the server closes the account's connections. */
    const rename = (): void => {
      usernames.set("ann", NEW.name);
      avatars.set("ann", NEW.avatar);
      world.gateway.refreshUserSessions("ann");
    };
    const back = async (page: Client): Promise<Client> => {
      const again = await world.connect("ann", { inPlaceOf: page, fives: true });
      await world.settle();
      return again;
    };
    const people = (): Promise<Client[]> => world.connectAll(["ann", "ben", "cid", "dan", "eve"], { fives: true });
    return { world, rename, back, people };
  }

  /** The match of `owner` and the three others is on, `eve` views it and has the list of rooms open. */
  async function matchOf(world: ClassicWorld, [owner, ...others]: readonly Client[], eve: Client): Promise<string> {
    const roomId = await world.roomOf(owner!, FEE, 100, rules);
    others.forEach((client, at) => client.sit(roomId, (at + 1) as 1 | 2 | 3));
    eve.view(roomId);
    eve.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    await world.settle();
    await world.advance(10_000);
    expect(eve.room()!.room.state).toBe("PLAYING");
    return roomId;
  }

  it("is seen with them in the room that waits and in the list, as its owner too", async () => {
    const { world, rename, back, people } = renaming();
    const [ann, ben, , , eve] = await people();
    const roomId = await world.roomOf(ann!, 0, 100, rules);
    ben!.sit(roomId, 1);
    eve!.view(roomId);
    eve!.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    await world.settle();

    rename();
    const annAgain = await back(ann!);
    await world.advance(LIST_COALESCE_MS);

    for (const client of [annAgain, ben!, eve!]) expect(client.room()!.room.seats[0]).toMatchObject({ ...NEW, away: false });
    expect(eve!.lists().at(-1)!.rooms).toMatchObject([{ owner: NEW, seats: [NEW, { name: "ben" }, {}, {}] }]);
  });

  it("is seen with them in a match that goes on, at its end and in the next one, and is paid as before", async () => {
    const { world, rename, back, people } = renaming();
    const [ann, ben, cid, dan, eve] = await people();
    // Ann sits at another's table: what is hers there is her seat alone.
    const roomId = await matchOf(world, [ben!, ann!, cid!, dan!], eve!);
    const before = eve!.room()!.room;
    const wakesAt = world.clock.nextFireAt();

    rename();
    const annAgain = await back(ann!);

    for (const client of [annAgain, ben!, eve!]) expect(client.room()!.room).toEqual({ ...before, seats: [before.seats[0], { ...before.seats[1], ...NEW }, before.seats[2], before.seats[3]] });
    expect(world.clock.nextFireAt()).toBe(wakesAt);
    await world.advance(LIST_COALESCE_MS);
    expect(eve!.lists().at(-1)!.rooms[0]!.seats[1]).toMatchObject(NEW);

    world.rooms.matchEnded(roomId, world.matches.started[0]!.matchId, [1, 0, 2, 3]);
    await world.settle();
    expect(eve!.room()!.room).toMatchObject({ state: "RESULT", seats: [{ name: "ben" }, NEW, {}, {}] });
    expect(world.memory.settled[0]!.payouts[0]).toMatchObject({ userId: "ann" });
    ben!.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    await world.settle();
    expect(eve!.room()!.room).toMatchObject({ state: "REMATCH", seats: [{ name: "ben" }, NEW, {}, {}] });
  });

  it("is named so in the list also as the owner of a match they have left", async () => {
    const { world, rename, back, people } = renaming();
    const [ann, ben, cid, dan, eve] = await people();
    const roomId = await matchOf(world, [ann!, ben!, cid!, dan!], eve!);
    ann!.leave(roomId);
    await world.settle();
    // The list that tells of their leaving is sent: the new name has to ask for one of its own.
    await world.advance(LIST_COALESCE_MS);

    rename();
    await back(ann!);
    await world.advance(LIST_COALESCE_MS);

    expect(eve!.lists().at(-1)!.rooms).toMatchObject([{ owner: NEW, seats: [{ kind: "leaverBot" }, {}, {}, {}] }]);
  });

  it("is seated with them when the request for the seat was sent under the old name", async () => {
    const { world, rename, back, people } = renaming();
    const [ann, ben, cid] = await people();
    const roomId = await world.roomOf(ben!, FEE, 100, rules);
    cid!.sit(roomId, 2);
    await world.settle();
    // The room is busy paying cid back while ann asks for a seat.
    let paid: () => void = () => undefined;
    world.memory.refund = () => new Promise<void>((resolve) => (paid = resolve));
    cid!.leave(roomId);
    ann!.sit(roomId, 1);
    await new Promise((resolve) => setImmediate(resolve));
    rename();
    const returning = back(ann!);
    await new Promise((resolve) => setImmediate(resolve));
    paid();
    await returning;

    expect(ben!.room()!.room.seats[1]).toMatchObject(NEW);
  });
});

it("another look does not bring back the picture a person had when their older page was opened", async () => {
  const avatars = new Map([["ann", "avatar-01"]]);
  let worn: PublicLoadout = {};
  const world = new ClassicWorld({ avatars, looks: async () => worn });
  const [ann, ben] = await world.connectAll(["ann", "ben"]);
  const roomId = await world.roomOf(ann!, 0);
  ben!.view(roomId);
  avatars.set("ann", "avatar-07");
  // A new picture closes no connection: the older page stays open beside the one that knows it.
  const newer = await world.connect("ann");
  await world.settle();
  expect(ben!.room()!.room.seats[0]).toMatchObject({ avatar: "avatar-07" });
  newer.drop();

  worn = { frame: "frame.gold-casino" };
  await world.gateway.refreshLoadout("ann");
  await world.settle();

  expect(ben!.room()!.room.seats[0]).toMatchObject({ avatar: "avatar-07", loadout: worn });
});

describe("the room list", () => {
  it("is sent whole on subscribing, then at most once per 200 ms after changes, and not after unsubscribing", async () => {
    const world = new ClassicWorld();
    const [ann, ben, lobby] = await world.connectAll(["ann", "ben", "lou"]);
    lobby!.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    await world.settle();
    expect(lobby!.lists().map((list) => list.rooms)).toEqual([[]]);

    const roomId = await world.roomOf(ann!, 0);
    ben!.sit(roomId, 1);
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 2 });
    await world.settle();
    expect(lobby!.lists()).toHaveLength(1);
    await world.advance(LIST_COALESCE_MS);

    expect(lobby!.lists()).toHaveLength(2);
    expect(lobby!.lists()[1]!.rooms).toEqual([
      {
        id: roomId,
        owner: { name: "ann", avatar: "avatar-of-ann", publicKey: publicKeyOf("ann") },
        target: 100,
        entryFee: 0,
        state: "WAITING",
        seats: [
          { kind: "human", name: "ann", avatar: "avatar-of-ann", publicKey: publicKeyOf("ann"), pending: false, away: false },
          { kind: "human", name: "ben", avatar: "avatar-of-ben", publicKey: publicKeyOf("ben"), pending: false, away: false },
          { kind: "bot" },
          { kind: "free" }
        ]
      }
    ]);

    // A change after a send is sent too, 200 ms after it; changes that keep coming are still sent at that pace.
    ann!.say({ type: "CLASSIC_REMOVE_BOT", roomId, seat: 2 });
    await world.settle();
    await world.advance(LIST_COALESCE_MS - 1);
    expect(lobby!.lists()).toHaveLength(2);
    await world.advance(1);
    expect(lobby!.lists()).toHaveLength(3);
    for (let n = 0; n < 4; n += 1) {
      ann!.say({ type: n % 2 === 0 ? "CLASSIC_ADD_BOT" : "CLASSIC_REMOVE_BOT", roomId, seat: 2 });
      await world.settle();
      await world.advance(LIST_COALESCE_MS / 2);
    }
    expect(lobby!.lists()).toHaveLength(5);

    lobby!.say({ type: "CLASSIC_LIST_UNSUBSCRIBE" });
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 2 });
    await world.advance(LIST_COALESCE_MS);
    expect(lobby!.lists()).toHaveLength(5);
  });
});

describe("the boundary", () => {
  it("refuses what is not a Classic request, and a room that is not there to sit, view or move in", async () => {
    const world = new ClassicWorld();
    const ann = await world.connect("ann");

    ann.say({ type: "CLASSIC_SIT", roomId: "r", seat: 9 });
    ann.say({ type: "CLASSIC_NONSENSE" });
    ann.view("no-such-room");
    ann.sit("no-such-room", 0);
    ann.say({ type: "CLASSIC_PLAY", roomId: "r", turnId: 1, tile: { side1: 1, side2: 2 }, end: "left" });
    await world.settle();

    expect(ann.errors()).toEqual(["invalid", "invalid", "room_not_found", "room_not_found", "room_not_found"]);
  });

  it("limits how fast one person creates rooms and takes or leaves seats", async () => {
    const world = new ClassicWorld({ messageBudget: { burst: 1000, refillPerSecond: 1000, closeAfterRejected: 1000 } });
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, 0);
    for (let n = 0; n < 5; n += 1) {
      ben!.sit(roomId, 1);
      ben!.leave(roomId);
    }
    await world.settle();

    expect(ben!.errors().filter((code) => code === "rate_limited")).toHaveLength(2);
  });

  it("a person's limits are theirs across connections: a reconnect does not refill them", async () => {
    const world = new ClassicWorld({ messageBudget: { burst: 1000, refillPerSecond: 1000, closeAfterRejected: 1000 } });
    const ann = await world.connect("ann");
    for (let n = 0; n < 3; n += 1) ann.create(100, 7);
    await world.advance(1_000);
    ann.drop();
    const again = await world.connect("ann");

    again.create();
    await world.settle();

    expect(again.errors()).toEqual(["rate_limited"]);
  });

  it("a client that did not name classic1 is sent nothing of Classic's", async () => {
    const world = new ClassicWorld();
    const old = await world.connect("old", { classic: false });
    const ann = await world.connect("ann");
    old.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    await world.roomOf(ann, 0);
    await world.advance(LIST_COALESCE_MS);

    expect(old.frames.join("")).not.toContain("CLASSIC_");
  });
});
