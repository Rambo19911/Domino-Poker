import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { describe, expect, it, vi } from "vitest";

import { openPurses, PURSE_START } from "../reactions/purses.js";
import { type Client, ClassicWorld, firstLegal } from "./classicWorld.js";

/** Gifts at a Classic table, over sockets and real wallets: who pays, who is told, and that the match does not notice. */

const INTERVAL = 10_000;
const ESPRESSO = { giftId: "gift.espresso", count: 1 };
const NONE = [undefined, undefined, undefined, undefined];

async function opened() {
  const purses = await openPurses(["ann", "ben"]);
  const world = new ClassicWorld({ tables: "live", seeds: () => "gift-1", purse: purses });
  purses.clock = world.clock.now;
  return { world, purses };
}

/** A free room with `people` from seat 0 on and bots in the rest. */
async function room(world: ClassicWorld, people: readonly Client[]): Promise<string> {
  const [host] = people as [Client];
  const roomId = await world.roomOf(host, 0, 50);
  for (const seat of [1, 2, 3] as const) {
    if (people[seat] === undefined) host.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    else people[seat].sit(roomId, seat);
  }
  await world.settle();
  return roomId;
}

/** The same with its match on. */
async function match(world: ClassicWorld, people: readonly Client[]): Promise<string> {
  const roomId = await room(world, people);
  await world.advance(CLASSIC_CONFIG.countdownMs);
  expect(people[0]!.room()!.room.state).toBe("PLAYING");
  return roomId;
}

const roundsOver = (client: Client): number => client.tables().flatMap((frame) => (frame.type === "CLASSIC_EVENT" ? frame.events : [])).filter((event) => event.type === "ROUND_ENDED").length;

describe("gifts at a Classic table", () => {
  it("everyone in the room is told, who watches too, then sees it beside the seat; the receiver's coins stay as they were", async () => {
    const { world, purses } = await opened();
    const [ann, ben, eve] = (await world.connectAll(["ann", "ben", "eve"])) as [Client, Client, Client];
    const roomId = await match(world, [ann, ben]);
    eve.view(roomId);

    ann.give(roomId, 1, 1, "gift.rose");
    await vi.waitFor(() => expect(eve.gifts()).toHaveLength(1));

    for (const client of [ann, ben, eve]) {
      expect(client.classic().slice(-2)).toMatchObject([{ type: "CLASSIC_GIFT", roomId, fromSeat: 0, toSeat: 1, giftId: "gift.rose" }, { type: "CLASSIC_ROOM" }]);
      expect(client.shownGifts()).toEqual([undefined, { giftId: "gift.rose", count: 1 }, undefined, undefined]);
    }
    expect(await purses.balances()).toEqual([PURSE_START - 1_500, PURSE_START]);
  });

  it("the same request again is one gift: paid once, told to the room once; the sender is told that it succeeded", async () => {
    const { world, purses } = await opened();
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const roomId = await match(world, [ann, ben]);
    ann.give(roomId, 1, 1);
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ann.gifts()).toHaveLength(2));
    ann.give(roomId, 1, 1, "gift.clover");
    await vi.waitFor(() => expect(ann.errors()).toEqual(["gift_mismatch"]));
    expect(ben.gifts()).toEqual(["0>1 gift.espresso"]);
    expect(ben.shownGifts()[1]).toEqual(ESPRESSO);
    expect(await purses.balances()).toEqual([PURSE_START - 500, PURSE_START]);
  });

  it("too few coins and a second one within ten seconds are refused and cost nothing", async () => {
    const { world, purses } = await opened();
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const roomId = await match(world, [ann, ben]);
    ann.give(roomId, 1, 1, "gift.crown");
    await vi.waitFor(() => expect(ann.errors()).toEqual(["insufficient_coins"]));
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ann.gifts()).toHaveLength(1));
    ann.give(roomId, 2, 1);
    await vi.waitFor(() => expect(ann.errors()).toEqual(["insufficient_coins", "gift_rate_limited"]));
    expect(await purses.balances()).toEqual([PURSE_START - 500, PURSE_START]);
  });

  it("only an account that plays may give, to another seat, while the match is on; a bot may be given one", async () => {
    const { world, purses } = await opened();
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const guest = await world.connect(undefined);
    const roomId = await room(world, [ann, guest]);
    ann.give(roomId, 1, 1);
    await world.advance(CLASSIC_CONFIG.countdownMs);
    ben.view(roomId);
    ben.give(roomId, 1, 1);
    guest.give(roomId, 1, 0);
    ann.give(roomId, 1, 0);
    ann.give("no-such-room", 1, 1);
    await world.settle();
    expect(ann.errors().sort()).toEqual(["invalid", "not_playing", "room_not_found"]);
    expect([ben.errors(), guest.errors()]).toEqual([["not_playing"], ["guests_free_only"]]);
    ann.give(roomId, 1, 3);
    await vi.waitFor(() => expect(guest.gifts()).toEqual(["0>3 gift.espresso"]));
    expect(ben.room()!.room.seats[3]).toMatchObject({ kind: "bot", gift: ESPRESSO });
    expect(await purses.balances()).toEqual([PURSE_START - 500, PURSE_START]);
  });

  it("whoever joins during the round sees it, the room list does not, and it is gone as the round ends", async () => {
    const { world } = await opened();
    const [ann, ben, zed] = (await world.connectAll(["ann", "ben", "zed"])) as [Client, Client, Client];
    const roomId = await match(world, [ann, ben]);
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ben.shownGifts()[1]).toEqual(ESPRESSO));
    zed.say({ type: "CLASSIC_LIST_SUBSCRIBE" });
    expect(JSON.stringify(zed.lists())).not.toContain("gift");
    zed.view(roomId);
    expect([zed.gifts(), zed.shownGifts()[1]]).toEqual([[], ESPRESSO]);

    await world.playOut(roomId, [ann, ben], () => roundsOver(ann) === 1);
    for (const client of [ann, ben, zed]) expect(client.shownGifts()).toEqual(NONE);
  });

  it("one given between two rounds is shown in the next", async () => {
    const { world } = await opened();
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const roomId = await match(world, [ann, ben]);
    await world.playOut(roomId, [ann, ben], () => ann.table()!.table.phase.kind === "roundOver");
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ben.shownGifts()[1]).toEqual(ESPRESSO));
    await world.runUntil(() => ann.table()!.table.phase.kind === "playing");
    expect(ben.shownGifts()[1]).toEqual(ESPRESSO);
    await world.playOut(roomId, [ann, ben], () => roundsOver(ann) === 2);
    expect(ben.shownGifts()).toEqual(NONE);
  });

  it("a payment that failed is told to the sender alone, the log says so without its words, and the same request may be sent at once", async () => {
    const { world, purses } = await opened();
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const roomId = await match(world, [ann, ben]);
    purses.before = () => Promise.reject(new Error("SECRET-IN-MESSAGE"));
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ann.errors()).toEqual(["gift_rate_limited"]));
    expect(world.logged.filter((line) => line.includes("gift"))).toEqual([`[classic] room ${roomId}: a gift failed (Error)`]);
    purses.before = async () => undefined;
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ben.gifts()).toEqual(["0>1 gift.espresso"]));
    expect(await purses.balances()).toEqual([PURSE_START - 500, PURSE_START]);
  });
});

describe("the match does not notice a gift", () => {
  it("a move is not held up by a payment, and one that ends in the next match is not shown there", async () => {
    const { world, purses } = await opened();
    const ann = await world.connect("ann");
    const roomId = await match(world, [ann]);
    let pay = (): void => undefined;
    const open = new Promise<void>((resolve) => (pay = resolve));
    purses.before = () => open;
    ann.give(roomId, 1, 1);
    await world.playOut(roomId, [ann], () => ann.room()!.room.state !== "PLAYING");
    ann.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    await world.settle();
    await world.runUntil(() => ann.room()!.room.state === "PLAYING");
    pay();
    // It is paid all the same, and the sender is told so.
    await vi.waitFor(() => expect(ann.gifts()).toEqual(["0>1 gift.espresso"]));
    expect(ann.shownGifts()).toEqual(NONE);
    expect(await purses.balances()).toEqual([PURSE_START - 500, PURSE_START]);
    // The uuid is spent on the match before: it is no gift in this one.
    await world.run(INTERVAL);
    ann.give(roomId, 1, 1);
    await vi.waitFor(() => expect(ann.errors()).toEqual(["gift_mismatch"]));
  });

  it("a match with gifts in it is the same match: every table frame, the record and the stored moves", async () => {
    const played = async (giving: boolean): Promise<unknown> => {
      const { world } = await opened();
      const [ann, ben, eve] = (await world.connectAll(["ann", "ben", "eve"])) as [Client, Client, Client];
      const roomId = await match(world, [ann, ben]);
      eve.view(roomId);
      if (giving) {
        ann.give(roomId, 1, 1);
        ben.give(roomId, 2, 0);
        await vi.waitFor(() => expect(eve.gifts()).toHaveLength(2));
      }
      await world.playOut(roomId, [ann, ben], () => ann.room()!.room.state !== "PLAYING", firstLegal);
      return { frames: [ann, ben, eve].map((client) => client.tables()), room: ann.room(), settled: world.memory.settled, logged: world.logged, now: world.clock.now() };
    };
    const quiet = await played(false);
    expect(await played(true)).toEqual(quiet);
    expect(JSON.stringify(quiet)).not.toContain("gift.");
  });
});
