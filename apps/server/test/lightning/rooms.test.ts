import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { replayEvents } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { lightningSeed, type LightningOwners } from "../../src/store/lightning.js";
import { ClassicWorld, firstLegal } from "../classic/classicWorld.js";
import { flush, owning, playRoom, RoomWorld } from "./wholeGames.js";

/** Who owns Lightning is read as a game starts and kept with it, in a room of either kind. */

/** Owners that a test may change, and every question that was asked. */
function shop(...owners: string[]): { readonly owners: string[]; readonly asked: (readonly string[])[]; readonly ownersOf: LightningOwners } {
  const asked: (readonly string[])[] = [];
  return {
    owners,
    asked,
    ownersOf: async (userIds) => {
      asked.push(userIds);
      return new Set(userIds.filter((userId) => owners.includes(userId)));
    }
  };
}

describe("Domino Poker in a room", () => {
  it("the match is written down with its owners' seats, and a replay of it charges and turns up the same tiles", async () => {
    const { world } = await playRoom({ owners: owning("ben", "dan") });
    const [match] = world.started;

    expect(match!.lightningSeats).toEqual([1, 3]);
    const events = world.events.map(({ event }) => event);
    const strikes = events.filter((event) => event.type === "TILE_REVEALED");
    expect(strikes.map((event) => event.type === "TILE_REVEALED" && event.seat).sort()).toEqual([1, 3]);
    const replayed = replayEvents(events, match!.seed, match!.numberOfRounds, { seed: lightningSeed(match!.seed), seats: match!.lightningSeats! });
    expect(replayed).toMatchObject({ phase: "gameEnd", currentRound: 3 });
  });

  it("only accounts are asked about, once, and a guest or a bot never plays with it", async () => {
    const { owners: _owners, asked, ownersOf } = shop("ann");
    const world = new RoomWorld({ owners: ownersOf });
    const [ann, guest] = [await world.connect("ann"), await world.connect(undefined)];
    await world.seat([ann, guest]);
    await world.start(ann);

    expect(asked).toEqual([["ann"]]);
    expect(world.started[0]!.lightningSeats).toEqual([0]);
    expect(world.state()!.lightning!.charges.map(({ seat }) => seat)).toEqual([0]);
  });

  it("an account in two seats has one charge in the game, in its first seat", async () => {
    const world = new RoomWorld({ owners: owning("ann") });
    const [ben, first, second] = [await world.connect("ben"), await world.connect("ann"), await world.connect("ann", false, "another-device")];
    await world.seat([ben, first, second]);
    await world.start(ben);

    expect(world.started[0]!.players.map((player) => player.userId)).toEqual(["ben", "ann", "ann", undefined]);
    expect(world.started[0]!.lightningSeats).toEqual([1]);
    expect(world.state()!.lightning!.charges.map(({ seat }) => seat)).toEqual([1]);
  });

  it("bought in the middle of a game, it works from the next game on", async () => {
    const { owners, asked, ownersOf } = shop();
    const world = new RoomWorld({ owners: ownersOf });
    const ann = await world.connect("ann");
    await world.seat([ann], 1);
    await world.start(ann);
    owners.push("ann");
    while (world.state() !== undefined) world.step([ann]);

    expect(world.started.map((match) => match.lightningSeats)).toEqual([[]]);
    expect(ann.frames.join("")).not.toMatch(/chargedTile|revealed/u);

    // The room of a match that is over is gone: the next one is a new room.
    const again = await world.connect("ann", true);
    await world.seat([again], 1);
    await world.start(again);
    expect(asked).toHaveLength(2);
    expect(world.started.map((match) => match.lightningSeats)).toEqual([[], [0]]);
  });

  it("someone who may not start the game is refused as before, and nobody is asked about", async () => {
    const { asked, ownersOf } = shop("ann", "ben");
    const world = new RoomWorld({ owners: ownersOf });
    const [ann, ben] = [await world.connect("ann"), await world.connect("ben")];
    await world.seat([ann, ben]);
    await world.start(ben);

    expect(ben.typed("ERROR")).toHaveLength(1);
    expect(asked).toEqual([]);
    expect(world.started).toEqual([]);
  });

  it("a second click while the owners are read starts one game", async () => {
    const world = new RoomWorld({ owners: owning("ann") });
    const ann = await world.connect("ann");
    await world.seat([ann]);
    world.say(ann, { type: "START_GAME" });
    world.say(ann, { type: "START_GAME" });
    await flush();

    expect(world.started).toHaveLength(1);
    expect(ann.typed("GAME_STARTING")).toHaveLength(1);
  });

  it("a host who has moved to another room while the owners were read starts nothing there", async () => {
    let answer: (owners: ReadonlySet<string>) => void = () => undefined;
    const world = new RoomWorld({ owners: () => new Promise((resolve) => (answer = resolve)) });
    const [ann, ben] = [await world.connect("ann"), await world.connect("ben")];
    await world.seat([ann, ben]);
    await world.start(ann);
    world.say(ann, { type: "LEAVE_ROOM", roomId: world.roomId });
    await world.seat([ann]);
    answer(new Set(["ann", "ben"]));
    await flush();

    expect(world.started).toEqual([]);
    expect(ann.typed("ERROR")).toHaveLength(1);
  });

  it("an update that comes while the owners are read stops the start as one that came before it does", async () => {
    let updating = false;
    const world = new RoomWorld({
      mayStartGame: () => !updating,
      owners: async () => {
        updating = true;
        return new Set();
      }
    });
    const ann = await world.connect("ann");
    await world.seat([ann]);
    await world.start(ann);

    expect(world.started).toEqual([]);
    expect(ann.typed("ERROR")).toHaveLength(1);
  });

  it("with no wait before the first turn, the game still begins although time passed while the owners were read", async () => {
    const world = new RoomWorld({
      preGameDelayMs: 0,
      owners: async (userIds) => {
        world.clock.advance(40);
        return new Set(userIds);
      }
    });
    const ann = await world.connect("ann");
    await world.seat([ann]);
    await world.start(ann);

    // Pacing opens the first turn; a game that never began has no timer waiting, and `step` throws.
    while (world.state()!.currentTurn === undefined) world.step([]);
    expect(world.state()!.lightning!.charges).toHaveLength(1);
  });
});

describe("Classic in a room", () => {
  const frames = (client: { readonly frames: readonly string[] }): string => client.frames.join("");

  // A whole match with the bots' own thinking: some seconds, and more on a busy computer.
  it("only accounts are asked about, never the owner's bots; bought in the middle, it works from the next match on", { timeout: 30_000 }, async () => {
    const { owners, asked, ownersOf } = shop();
    let seeds = 0;
    const world = new ClassicWorld({ tables: "live", lightningOwners: ownersOf, seeds: () => `match-${(seeds += 1)}` });
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    const play = async (): Promise<void> => {
      const roomId = await world.roomOf(ann!, 100, 100);
      ben!.sit(roomId, 1);
      for (const seat of [2, 3]) ann!.say({ type: "CLASSIC_ADD_BOT", roomId, seat });
      await world.settle();
      await world.advance(CLASSIC_CONFIG.countdownMs);
      expect(ann!.room()!.room.state).toBe("PLAYING");
      if (owners.length === 0) owners.push("ann", "ben");
      await world.playOut(roomId, [ann!, ben!], () => ann!.room()!.room.state !== "PLAYING", firstLegal);
      for (const client of [ann!, ben!]) client.say({ type: "CLASSIC_LEAVE", roomId });
      await world.settle();
    };

    await play();
    expect(asked).toEqual([["ann", "ben"]]);
    expect(frames(ann!)).not.toMatch(/chargedTile|revealed/u);

    await play();
    expect(asked).toEqual([["ann", "ben"], ["ann", "ben"]]);
    expect(frames(ann!)).toMatch(/"chargedTile"/u);
  });
});
