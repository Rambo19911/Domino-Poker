import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type Client, ClassicWorld, firstLegal, type WorldOptions } from "./classicWorld.js";

/** Reactions at a Classic table, over sockets: who may send one, who is told, and that the match does not notice. */

const SLEEPY = "sticker.sleepy";
const INTERVAL = 5_000;

/** Who owns the pack `SLEEPY` is in. */
const owners = (...ids: string[]) => async (userId: string): Promise<readonly string[]> => (ids.includes(userId) ? ["stickers.moods"] : []);

const live = (options: WorldOptions = {}): ClassicWorld => new ClassicWorld({ tables: "live", seeds: () => "react-1", ...options });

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

afterEach(() => {
  vi.restoreAllMocks();
});

describe("reactions at a Classic table", () => {
  it("everyone in the room is told, the sender and who only watches too, with the seat it came from and nothing more", async () => {
    const world = live();
    const [ann, ben, eve, zed] = (await world.connectAll(["ann", "ben", "eve", "zed"])) as [Client, Client, Client, Client];
    const guest = await world.connect(undefined);
    const roomId = await match(world, [ann, ben, guest]);
    eve.view(roomId);
    zed.say({ type: "CLASSIC_LIST_SUBSCRIBE" });

    ann.react(roomId, "🙂");
    guest.react(roomId, "😎");
    await world.settle();

    for (const client of [ann, ben, guest, eve]) {
      expect(client.classic().filter((frame) => frame.type === "CLASSIC_REACTION")).toEqual([
        { type: "CLASSIC_REACTION", roomId, seat: 0, reactionId: "🙂" },
        { type: "CLASSIC_REACTION", roomId, seat: 2, reactionId: "😎" }
      ]);
      expect(client.errors()).toEqual([]);
    }
    expect(zed.reactions()).toEqual([]);
  });

  it("only from a seat of the match, and only while it is on", async () => {
    const world = live();
    const [ann, ben, eve] = (await world.connectAll(["ann", "ben", "eve"])) as [Client, Client, Client];
    const roomId = await room(world, [ann, ben]);
    ann.react(roomId, "🙂");
    await world.advance(CLASSIC_CONFIG.countdownMs);
    eve.view(roomId);
    eve.react(roomId, "🙂");
    ben.leave(roomId);
    ben.react(roomId, "🙂");
    await world.settle();
    for (const client of [ann, ben, eve]) expect([client.errors(), client.reactions()]).toEqual([["not_playing"], []]);

    await world.playOut(roomId, [ann], () => ann.room()!.room.state !== "PLAYING");
    ann.react(roomId, "🙂");
    ann.react("no-such-room", "🙂");
    await world.settle();
    expect(ann.errors().slice(1).sort()).toEqual(["not_playing", "room_not_found"]);
    expect(ann.reactions()).toEqual([]);
  });

  it("a sticker goes out for who owns its pack; who does not, and a guest, are told so, and nobody else hears of it", async () => {
    const world = live({ listOwned: owners("ann") });
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const guest = await world.connect(undefined);
    const roomId = await match(world, [ann, ben, guest]);

    for (const client of [ann, ben, guest]) client.react(roomId, SLEEPY);

    await vi.waitFor(() => expect([ben.errors(), guest.errors()]).toEqual([["reaction_not_owned"], ["reaction_not_owned"]]));
    await vi.waitFor(() => expect(ann.reactions()).toEqual([`0 ${SLEEPY}`]));
    expect([ben.reactions(), guest.reactions(), ann.errors()]).toEqual([[`0 ${SLEEPY}`], [`0 ${SLEEPY}`], []]);
  });

  it("one every five seconds from an account, whichever of its connections sends it", async () => {
    const world = live();
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const phone = await world.connect("ann");
    const roomId = await match(world, [ann, ben]);

    ann.react(roomId, "🙂");
    await world.run(INTERVAL - 1);
    phone.react(roomId, "😎");
    ben.react(roomId, "🤔");
    await world.run(1);
    phone.react(roomId, "😏");
    await world.settle();

    expect(phone.errors()).toEqual(["reaction_rate_limited"]);
    for (const client of [ann, phone, ben]) expect(client.reactions()).toEqual(["0 🙂", "1 🤔", "0 😏"]);
  });

  it("the turn stays the account's when it connects again, and what was sent before is not told later", async () => {
    const world = live();
    const [ann, ben] = (await world.connectAll(["ann", "ben"])) as [Client, Client];
    const roomId = await match(world, [ann, ben]);
    ann.react(roomId, "🙂");
    await world.settle();
    ann.drop();
    const back = await world.connect("ann", { inPlaceOf: ann });
    back.react(roomId, "🤔");
    await world.settle();
    expect(back.table()).toBeDefined();
    expect([back.errors(), back.reactions()]).toEqual([["reaction_rate_limited"], []]);
  });

  it("a person the server moves for may react, and it goes on moving for them: a reaction is no move", async () => {
    const world = live();
    const ann = await world.connect("ann");
    const roomId = await match(world, [ann]);
    const marked = (): boolean | undefined => ann.table()?.table.autopilot[0];
    await world.runUntil(() => marked() === true || ann.room()!.room.state !== "PLAYING");
    expect(marked()).toBe(true);
    const tables = ann.tables().length;

    ann.react(roomId, "🙂");
    await world.settle();

    expect(ann.reactions()).toEqual(["0 🙂"]);
    expect([ann.tables().length, marked()]).toEqual([tables, true]);
  });

  it("one that cannot be read is refused, the connection stays, and the next is taken", async () => {
    const world = live();
    const ann = await world.connect("ann");
    const roomId = await match(world, [ann]);
    ann.react(roomId, "sticker.newer-than-this-server");
    ann.say({ type: "CLASSIC_REACTION_SEND", roomId });
    ann.react(roomId, "🙂");
    await world.settle();
    expect(ann.errors()).toEqual(["invalid", "invalid"]);
    expect(ann.closedWith).toBeUndefined();
    expect(ann.reactions()).toEqual(["0 🙂"]);
  });

  it("if what an account owns cannot be read, it is told to wait, the log says so, and the match goes on", async () => {
    const world = live({ listOwned: () => Promise.reject(new Error("SECRET-IN-MESSAGE")) });
    const ann = await world.connect("ann");
    const roomId = await match(world, [ann]);
    ann.react(roomId, SLEEPY);
    await vi.waitFor(() => expect(ann.errors()).toEqual(["reaction_rate_limited"]));
    expect(world.logged.filter((line) => line.includes("reaction"))).toEqual([`[classic] room ${roomId}: a reaction failed (Error)`]);
    await world.playOut(roomId, [ann], () => ann.room()!.room.state !== "PLAYING");
    expect(ann.reactions()).toEqual([]);
  });
});

describe("the match does not notice a reaction", () => {
  it("everyone is told of it where it was sent among the moves", async () => {
    const world = live();
    const [ann, ben, eve] = (await world.connectAll(["ann", "ben", "eve"])) as [Client, Client, Client];
    const roomId = await match(world, [ann, ben]);
    eve.view(roomId);
    await world.runUntil(() => [ann, ben].some((client) => firstLegal(client) !== undefined));
    const mover = [ann, ben].find((client) => firstLegal(client) !== undefined)!;
    const other = mover === ann ? ben : ann;
    const { turnId, tile, end } = firstLegal(mover)!;
    const from = [ann, ben, eve].map((client) => client.classic().length);

    mover.react(roomId, "🙂");
    mover.play(roomId, turnId, tile, end);
    other.react(roomId, "😎");
    await world.settle();

    [ann, ben, eve].forEach((client, at) => {
      expect(client.classic().slice(from[at]).map((frame) => frame.type)).toEqual(["CLASSIC_REACTION", "CLASSIC_EVENT", "CLASSIC_REACTION"]);
    });
  });

  it("a move is not held up by the read of what an account owns, and the late answer is not for a match that is over", async () => {
    let answer = (): void => undefined;
    const read = new Promise<readonly string[]>((resolve) => (answer = () => resolve(["stickers.moods"])));
    const world = live({ listOwned: () => read });
    const ann = await world.connect("ann");
    const roomId = await match(world, [ann]);

    ann.react(roomId, SLEEPY);
    await world.playOut(roomId, [ann], () => ann.room()!.room.state !== "PLAYING");
    ann.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    await world.settle();
    await world.runUntil(() => ann.room()!.room.state === "PLAYING");
    answer();

    await vi.waitFor(() => expect(ann.errors()).toEqual(["not_playing"]));
    expect(ann.reactions()).toEqual([]);
  });

  it("a match with reactions in it is the same match: every frame, the record and the stored moves", async () => {
    const played = async (reacting: boolean): Promise<unknown> => {
      const world = live();
      const [ann, ben, eve] = (await world.connectAll(["ann", "ben", "eve"])) as [Client, Client, Client];
      const roomId = await match(world, [ann, ben]);
      eve.view(roomId);
      const choose = (client: Client) => {
        if (reacting) client.react(roomId, "🙂");
        return firstLegal(client);
      };
      await world.playOut(roomId, [ann, ben], () => ann.room()!.room.state !== "PLAYING", choose);
      expect(ann.reactions().length > 2).toBe(reacting);
      const late = await world.connect("fay");
      late.view(roomId);
      const without = (client: Client) => client.classic().filter((frame) => frame.type !== "CLASSIC_REACTION" && frame.type !== "CLASSIC_ERROR");
      return { frames: [ann, ben, eve, late].map(without), settled: world.memory.settled, logged: world.logged, now: world.clock.now() };
    };
    expect(await played(true)).toEqual(await played(false));
  });
});
