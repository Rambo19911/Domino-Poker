import { classic } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { ClassicWorld } from "../classic/classicWorld.js";
import { NetWorld } from "../cup/netWorld.js";
import { FOUR } from "../cup/tableWorld.js";
import { MpWorld } from "./mpWorld.js";

/** What an update asks of the games: who plays, and no new game while it comes. */

const REFUSED = { type: "ERROR", code: "FORBIDDEN", message: "An update is coming. New games start after it." };

describe("multiplayer rooms while an update comes", () => {
  it("the host cannot start: told why, the room waits on, and it starts when it may again", async () => {
    let may = false;
    const world = new MpWorld({ router: { mayStartGame: () => may } });
    const [ann, ben] = [await world.connect("ann"), await world.connect("ben")];
    const roomId = await world.room([ann, ben]);

    expect(await ann.ask({ type: "START_GAME" }, "ERROR")).toEqual(REFUSED);

    expect(world.rooms.findRoom(roomId).status).toBe("WAITING");
    expect(ann.all("STATE_SNAPSHOT")).toEqual([]);
    may = true;
    await ann.ask({ type: "START_GAME" }, "STATE_SNAPSHOT");
  });

  it("counts the people at running matches, a disconnected one too, and nobody in a waiting room, no bot, no leaver", async () => {
    const world = new MpWorld();
    const [ann, ben, cid] = [await world.connect("ann"), await world.connect("ben", true), await world.connect("cid")];
    await world.room([cid]);
    expect(world.rooms.playingHumans()).toBe(0);

    await world.match([ann, ben]);
    expect(world.rooms.playingHumans()).toBe(2);
    world.gateway.close(ben);
    expect(world.rooms.playingHumans()).toBe(2);
    await ann.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");
    expect(world.rooms.playingHumans()).toBe(1);
    world.timer.advance(60_000);
    expect(world.rooms.playingHumans()).toBe(0);
  });
});

describe("a room that is gone", () => {
  const asks = (roomId: string) =>
    [
      { type: "REQUEST_SNAPSHOT", roomId, lastSeq: 3 },
      { type: "PLAYER_RESUME", roomId },
      { type: "SUBMIT_BID", roomId, requestId: "r", turnId: "t", bid: 1 },
      { type: "REQUEST_HINT", roomId, requestId: "r", turnId: "t" },
      { type: "LEAVE_ROOM" }
    ] as const;

  it.each(asks("room-of-the-process-before"))("$type after a restart says ROOM_NOT_FOUND", async (message) => {
    const ann = await new MpWorld().connect("ann");
    expect((await ann.ask(message, "ERROR")).code).toBe("ROOM_NOT_FOUND");
  });

  it("is so for a room that was here and is over, but not for other people's room", async () => {
    const world = new MpWorld();
    const [ann, ben] = [await world.connect("ann"), await world.connect("ben")];
    const roomId = await world.match([ann]);
    expect((await ben.ask({ type: "REQUEST_SNAPSHOT", roomId }, "ERROR")).code).toBe("FORBIDDEN");

    await ann.ask({ type: "LEAVE_ROOM" }, "ROOM_LEFT");

    expect((await ann.ask({ type: "REQUEST_SNAPSHOT", roomId }, "ERROR")).code).toBe("ROOM_NOT_FOUND");
  });
});

describe("Classic rooms while an update comes", () => {
  const START_MS = 60_000;

  it("nobody creates, sits, adds a bot or plays again; the rooms stay and people may leave", async () => {
    let may = true;
    const world = new ClassicWorld({ mayStartGame: () => may });
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, 100);
    ben!.view(roomId);
    may = false;

    ben!.create();
    ben!.sit(roomId, 1);
    ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat: 2 });
    await world.settle();

    expect(ben!.errors()).toEqual(["wrong_state", "wrong_state"]);
    expect(ann!.errors()).toEqual(["wrong_state"]);
    expect(ann!.room()!.room.seats.map((seat) => seat.kind)).toEqual(["human", "free", "free", "free"]);
    ann!.leave(roomId);
    await world.settle();
    expect(ann!.closures()).toHaveLength(1);
  });

  it("a countdown that runs may start its match; the next one may not begin", async () => {
    let may = true;
    const nudges: number[] = [];
    const world = new ClassicWorld({ mayStartGame: () => may, matchChanged: () => nudges.push(world.rooms.playingHumans()) });
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const roomId = await world.roomOf(ann!, 0);
    ben!.sit(roomId, 1);
    for (const seat of [2, 3]) ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
    await world.settle();
    expect(world.rooms.playingHumans()).toBe(0);
    may = false;

    await world.advance(START_MS);

    expect(ann!.room()!.room.state).toBe("PLAYING");
    expect(world.rooms.playingHumans()).toBe(2);
    expect(nudges).toEqual([2]);
    ben!.drop();
    await world.settle();
    expect(world.rooms.playingHumans()).toBe(2);
    await world.connect("ben", { inPlaceOf: ben! });

    world.rooms.matchEnded(roomId, `${roomId}:m1`, [0, 1, 2, 3]);
    await world.settle();
    expect(world.rooms.playingHumans()).toBe(0);
    expect(nudges).toEqual([2, 0]);
    ann!.say({ type: "CLASSIC_PLAY_AGAIN", roomId });
    await world.settle();
    expect(ann!.errors()).toEqual(["wrong_state"] satisfies classic.ClassicErrorCode[]);
  });
});

describe("cup tables", () => {
  it("count their people until the table is gone", async () => {
    const world = new NetWorld();
    expect(world.tables.playingHumans()).toBe(0);
    const key = world.open({ people: [FOUR[0]!, FOUR[1]!, null, null] });
    expect(world.tables.playingHumans()).toBe(2);
    world.tables.dispose(key);
    expect(world.tables.playingHumans()).toBe(0);
  });
});
