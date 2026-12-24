import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { describe, expect, it, vi } from "vitest";

import { LIST_COALESCE_MS } from "../../src/classic/ClassicRooms.js";
import { openPurses } from "../reactions/purses.js";
import { type Client, ClassicWorld, START_COINS } from "./classicWorld.js";

/**
 * All Fives rooms over sockets, beside pages from before them. An old page names
 * `classic1` alone and would show such a room as Classic's, so it is told
 * nothing of one, not even while its own person sits there in another tab.
 */

const FEE = 100;
const NO_SUCH_ROOM = "00000000-0000-4000-8000-999999999999";

/** Every Classic frame of a client, byte for byte. */
const heard = (client: Client): string[] => client.frames.filter((frame) => frame.startsWith(`{"type":"${classic.CLASSIC_MESSAGE_PREFIX}`));

const autopilots = (world: ClassicWorld): string[] => world.matches.calls.filter((call) => call.startsWith("autopilot"));

/** An All Fives room of the first of these with the others seated, all from new pages. */
async function fivesRoom(world: ClassicWorld, people: readonly Client[], fee = FEE): Promise<string> {
  const [owner, ...others] = people as [Client, ...Client[]];
  owner.create(100, fee, "fives");
  await world.settle();
  const roomId = owner.roomId();
  others.forEach((client, index) => client.sit(roomId, (index + 1) as 1 | 2 | 3));
  await world.settle();
  return roomId;
}

async function newPages(world: ClassicWorld, names: readonly string[]): Promise<Client[]> {
  const clients: Client[] = [];
  for (const name of names) clients.push(await world.connect(name, { fives: true }));
  return clients;
}

/** Everything a page may ask of a room it names. */
function askEverything(client: Client, roomId: string): void {
  client.view(roomId);
  client.sit(roomId, 3);
  client.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 3 });
  client.say({ type: "CLASSIC_REMOVE_BOT", roomId, seat: 3 });
  client.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
  client.play(roomId, 0, { side1: 6, side2: 6 }, "left");
  client.chat(roomId, "hello");
  client.react(roomId, "🙂");
  client.give(roomId, 1, 1);
  client.leave(roomId);
}

describe("a page that knows Classic alone", () => {
  it("is sent no byte about an All Fives room: not in the list, not by its id, not of its person's seat in another tab", async () => {
    const purses = await openPurses(["ann", "ben"]);
    const world = new ClassicWorld({ fives: true, purse: purses });
    purses.clock = world.clock.now;
    const [ann, ben, cid, dan] = (await newPages(world, ["ann", "ben", "cid", "dan"])) as [Client, Client, Client, Client];
    const annOld = await world.connect("ann");
    const eveOld = await world.connect("eve");
    for (const client of [annOld, eveOld]) client.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    const before = [heard(annOld), heard(eveOld)];
    expect(before.map((frames) => frames.length)).toEqual([1, 1]);

    // A room's whole life, with every kind of message a room has: views, a refusal, chat, a match, a reaction, gifts, its end.
    const roomId = await fivesRoom(world, [ann, ben, cid]);
    ann.create(100, 0, "fives");
    ann.sit(roomId, 1);
    ann.chat(roomId, "one more?");
    await world.settle();
    expect(ann.errors()).toEqual(["already_seated", "already_seated"]);
    await world.advance(LIST_COALESCE_MS);
    dan.sit(roomId, 3);
    await world.settle();
    await world.advance(CLASSIC_CONFIG.countdownMs);
    ann.react(roomId, "🙂");
    ann.give(roomId, 1, 1);
    // The same request again is answered to its sender alone.
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ann.gifts()).toHaveLength(2));
    const annAgain = await world.connect("ann");
    world.rooms.matchEnded(roomId, world.matches.started[0]!.matchId, [0, 1, 2, 3]);
    await world.settle();
    ann.leave(roomId);
    await world.settle();
    await world.advance(LIST_COALESCE_MS);

    expect(ben.closures()).toHaveLength(1);
    expect(ann.types()).toEqual(expect.arrayContaining(["CLASSIC_ROOM", "CLASSIC_CHAT", "CLASSIC_REACTION", "CLASSIC_GIFT", "CLASSIC_ERROR", "CLASSIC_ROOM_CLOSED"]));
    expect([heard(annOld), heard(eveOld)]).toEqual(before);
    expect(heard(annAgain)).toEqual([]);
  });

  it("that names an All Fives room is answered as for a room that is not there, and changes nothing in it", async () => {
    const world = new ClassicWorld({ fives: true });
    const [ann, ben] = (await newPages(world, ["ann", "ben"])) as [Client, Client];
    const annOld = await world.connect("ann");
    const eveOld = await world.connect("eve");
    const roomId = await fivesRoom(world, [ann, ben]);
    const annSaw = heard(ann);

    for (const client of [annOld, eveOld]) {
      askEverything(client, roomId);
      await world.settle();
      const asked = heard(client);
      askEverything(client, NO_SUCH_ROOM);
      await world.settle();
      expect(asked).toHaveLength(10);
      expect(asked.map((frame) => frame.replace(roomId, NO_SUCH_ROOM))).toEqual(heard(client).slice(asked.length));
      expect(new Set(client.errors())).toEqual(new Set(["room_not_found"]));
    }
    expect(heard(ann)).toEqual(annSaw);
  });

  it("cannot open one: the request is refused to it alone, and nothing is charged", async () => {
    const world = new ClassicWorld({ fives: true });
    const annOld = await world.connect("ann");
    const [ann] = (await newPages(world, ["ann"])) as [Client];

    annOld.create(100, FEE, "fives");
    await world.settle();

    expect(annOld.classic()).toEqual([{ type: "CLASSIC_ERROR", code: "invalid" }]);
    expect(heard(ann)).toEqual([]);
    expect(world.memory.balance("ann")).toBe(START_COINS);
  });
});

describe("one person with an old and a new page open", () => {
  it("is away from their All Fives match once the new page closes, and back only with a new one", async () => {
    const world = new ClassicWorld({ fives: true });
    const [ann, ben, cid, dan] = (await newPages(world, ["ann", "ben", "cid", "dan"])) as [Client, Client, Client, Client];
    const roomId = await fivesRoom(world, [ann, ben, cid, dan]);
    const benOld = await world.connect("ben");
    await world.advance(CLASSIC_CONFIG.countdownMs);
    const { matchId } = world.matches.started[0]!;

    ben.drop();
    await world.settle();
    expect(autopilots(world)).toEqual([`autopilot ${matchId} 1 on`]);
    expect(ann.room()!.room.seats[1]).toMatchObject({ name: "ben", away: true });

    // Another old page does not bring them back, and the old ones going changes nothing more.
    const benOlder = await world.connect("ben");
    benOld.drop();
    await world.settle();
    expect(autopilots(world)).toHaveLength(1);

    const benNew = await world.connect("ben", { fives: true });
    await world.settle();
    expect(autopilots(world)).toEqual([`autopilot ${matchId} 1 on`, `autopilot ${matchId} 1 off`]);
    expect(benNew.room()).toMatchObject({ you: 1, room: { id: roomId, rules: "fives", state: "PLAYING" } });

    // With two new pages, one going is not the person going.
    const benSecond = await world.connect("ben", { fives: true });
    benNew.drop();
    benOlder.drop();
    await world.settle();
    expect(autopilots(world)).toHaveLength(2);
    benSecond.drop();
    await world.settle();
    expect(autopilots(world)).toHaveLength(3);
  });

  it("before a match loses the seat with the new page and gets the fee back, and a room whose owner did so closes", async () => {
    const world = new ClassicWorld({ fives: true });
    const [ann, ben] = (await newPages(world, ["ann", "ben"])) as [Client, Client];
    const roomId = await fivesRoom(world, [ann, ben]);
    await world.connect("ann");
    await world.connect("ben");

    ben.drop();
    await world.settle();
    expect(ann.room()!.room.seats[1]).toEqual({ kind: "free" });
    expect(world.memory.balance("ben")).toBe(START_COINS);

    ann.drop();
    await world.settle();
    expect(world.rooms.isLive(roomId)).toBe(true);
    await world.advance(10_000);
    expect(world.rooms.isLive(roomId)).toBe(false);
    expect(world.memory.balance("ann")).toBe(START_COINS);
  });

  it("takes no seat when the new page goes before the room gets to the request", async () => {
    const world = new ClassicWorld({ fives: true });
    const [ann, ben] = (await newPages(world, ["ann", "ben"])) as [Client, Client];
    const roomId = await fivesRoom(world, [ann]);
    await world.connect("ben");

    ben.sit(roomId, 1);
    ben.drop();
    await world.settle();

    expect(ann.room()!.room.seats[1]).toEqual({ kind: "free" });
    expect(world.memory.count("classic_entry")).toBe(1);
  });

  it("keeps a Classic seat with either page: one seat, whichever game", async () => {
    const world = new ClassicWorld({ fives: true });
    const [ann, ben] = (await newPages(world, ["ann", "ben"])) as [Client, Client];
    const benOld = await world.connect("ben");
    const classicRoom = await world.roomOf(ann, FEE);
    const [cid] = (await newPages(world, ["cid"])) as [Client];
    const fives = await fivesRoom(world, [cid]);
    ben.sit(classicRoom, 1);
    await world.settle();
    expect(heard(benOld)).toEqual(heard(ben));

    ben.sit(fives, 1);
    await world.settle();
    expect(ben.errors()).toEqual(["already_seated"]);
    expect(benOld.errors()).toEqual([]);

    ben.drop();
    await world.settle();
    expect(ann.room()!.room.seats[1]).toMatchObject({ kind: "human", name: "ben" });
  });
});

describe("a page that knows both games", () => {
  it("sees which game a room is for, in the list and in the room, and is told what may be opened", async () => {
    const world = new ClassicWorld({ fives: true });
    const [ann, ben, eve] = (await newPages(world, ["ann", "ben", "eve"])) as [Client, Client, Client];
    const eveOld = await world.connect("eve");
    for (const client of [eve, eveOld]) client.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    const classicRoom = await world.roomOf(ann, 0);
    await world.advance(LIST_COALESCE_MS);
    const fives = await fivesRoom(world, [ben], 0);
    await world.advance(LIST_COALESCE_MS);

    expect(ben.room()!.room).toMatchObject({ id: fives, rules: "fives" });
    expect(ann.room()!.room).not.toHaveProperty("rules");
    const list = eve.lists().at(-1)!;
    expect(list.games).toEqual(["classic", "fives"]);
    expect(list.rooms.map(({ id, rules }) => [id, rules])).toEqual([
      [fives, "fives"],
      [classicRoom, undefined]
    ]);
    // The old page's list: the Classic room alone, sent for its own changes alone.
    expect(eveOld.lists().map(({ rooms }) => rooms.map(({ id }) => id))).toEqual([[], [classicRoom]]);
    expect(eveOld.lists().at(-1)).not.toHaveProperty("games");

    // The first list, on subscribing, is each page's own too.
    const [late, lateOld] = [await world.connect("dan", { fives: true }), await world.connect("dan")];
    for (const client of [late, lateOld]) client.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    expect(late.lists()).toEqual([list]);
    expect(lateOld.lists()).toEqual([{ ...eveOld.lists().at(-1), serverNow: list.serverNow }]);
  });
});

describe("Classic beside All Fives", () => {
  /** What an old and a new page are sent of one Classic room and the list, while another room may be open. */
  async function classicEvening(fives: boolean): Promise<{ readonly old: string[]; readonly fresh: string[]; readonly ledger: ReadonlyMap<string, number>; readonly calls: readonly string[] }> {
    const world = new ClassicWorld({ fives });
    const [ann, ben, cid, dan, eve] = (await world.connectAll(["ann", "ben", "cid", "dan", "eve"])) as [Client, Client, Client, Client, Client];
    const benNew = await world.connect("ben", { fives: true });
    const fay = await world.connect("fay", { fives: true });
    eve.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    const roomId = await world.roomOf(ann, FEE);
    eve.view(roomId);
    if (fives) await fivesRoom(world, [fay]);
    // Off the beat of the Classic room's changes: a list due for the one is not sent for the other.
    await world.advance(150);
    for (const [client, seat] of [[ben, 1], [cid, 2], [dan, 3]] as const) client.sit(roomId, seat);
    await world.settle();
    if (fives) fay.say({ type: "CLASSIC_ADD_BOT", roomId: fay.roomId(), seat: 1 });
    await world.advance(CLASSIC_CONFIG.countdownMs);
    if (fives) fay.leave(fay.roomId());
    ben.drop();
    cid.drop();
    await world.settle();
    benNew.drop();
    await world.settle();
    world.rooms.matchEnded(roomId, world.matches.started[0]!.matchId, [0, 1, 2, 3]);
    await world.settle();
    ann.leave(roomId);
    await world.settle();
    await world.advance(LIST_COALESCE_MS);
    const ledger = new Map([...world.memory.ledger].filter(([key]) => !key.includes("|fay|")));
    return { old: [ann, ben, cid, dan, eve].flatMap(heard), fresh: heard(benNew), ledger, calls: world.matches.calls };
  }

  it("sends every page the same bytes of a Classic room and moves the same coins, All Fives on or off", async () => {
    const off = await classicEvening(false);
    const on = await classicEvening(true);

    expect(off.old.length).toBeGreaterThan(30);
    expect(on).toEqual(off);
    expect(on.calls).toHaveLength(2);
    expect(off.old.join("\n")).not.toMatch(/"rules"|"games"/);
  });
});

describe("CLASSIC_FIVES=off", () => {
  it("offers no All Fives and refuses to open one; a new page is sent what an old one is", async () => {
    const world = new ClassicWorld();
    const [ann, eve] = (await newPages(world, ["ann", "eve"])) as [Client, Client];
    const eveOld = await world.connect("eve");
    for (const client of [eve, eveOld]) client.say({ type: "CLASSIC_LIST_SUBSCRIBE" });

    ann.create(100, FEE, "fives");
    await world.settle();
    expect(ann.classic()).toEqual([{ type: "CLASSIC_ERROR", code: "invalid" }]);
    expect(world.memory.balance("ann")).toBe(START_COINS);

    ann.create(100, FEE, "classic");
    await world.settle();
    await world.advance(LIST_COALESCE_MS);
    expect(ann.room()!.room).not.toHaveProperty("rules");
    expect(eve.lists()).toHaveLength(2);
    expect(eve.lists().at(-1)).not.toHaveProperty("games");
    expect(heard(eve)).toEqual(heard(eveOld));
  });
});

describe("while the tables play Classic alone", () => {
  it("an All Fives room does not take its last player, so no match starts and no fee is banked; Classic's does", async () => {
    const world = new ClassicWorld({ fives: true, tables: "live" });
    const [ann, ben, cid, dan] = (await newPages(world, ["ann", "ben", "cid", "dan"])) as [Client, Client, Client, Client];
    const roomId = await fivesRoom(world, [ann, ben, cid]);

    dan.sit(roomId, 3);
    dan.sit(roomId, 1);
    ann.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 3 });
    await world.settle();
    expect(dan.errors()).toEqual(["wrong_state", "seat_taken"]);
    expect(ann.errors()).toEqual(["wrong_state"]);
    expect(world.memory.balance("dan")).toBe(START_COINS);

    // A seat freed is a seat to take.
    cid.leave(roomId);
    dan.sit(roomId, 3);
    await world.settle();
    expect(ann.room()!.room).toMatchObject({ state: "WAITING", seats: [{ name: "ann" }, { name: "ben" }, { kind: "free" }, { name: "dan" }] });

    await world.advance(60 * 60_000);
    expect(world.memory.begun).toEqual([]);
    expect(ann.closures()).toMatchObject([{ roomId, reason: "expired" }]);
    expect(world.memory.balanced()).toEqual({ fees: 4 * FEE, out: 4 * FEE });

    const classicRoom = await world.roomOf(ann, FEE);
    [ben, cid, dan].forEach((client, index) => client.sit(classicRoom, (index + 1) as 1 | 2 | 3));
    await world.settle();
    await world.advance(CLASSIC_CONFIG.countdownMs);
    expect(ann.room()!.room.state).toBe("PLAYING");
  });
});
