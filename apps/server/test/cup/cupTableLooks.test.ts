import type { cup, PublicLoadout } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { cupGateway } from "../../src/cup/cupGateway.js";
import { NetWorld, type Client } from "./netWorld.js";
import { DEAL_PAUSE, FOUR, openTable, playOut, sightOf } from "./tableWorld.js";

/**
 * What the people at a cup table wear, as the clients at it are told. The looks
 * are read by the real gateway, which signs a player in without waiting for them.
 */

const STEEL: PublicLoadout = { frame: "frame.brushed-steel" };
const GOLD: PublicLoadout = { frame: "frame.gold-casino", vault: "3".repeat(28) };

/** Lets every read of a look that is under way end. */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

type View = cup.SeatTableMessage["view"] | cup.PublicTableMessage["view"];
const worn = (view: View | undefined): unknown[] => view!.seats.map((seat) => (seat.kind === "user" ? seat.loadout : "bot"));

describe("what people wear at a cup table", () => {
  let looks: Map<string, PublicLoadout>;
  let world: NetWorld;

  beforeEach(() => {
    looks = new Map([["ann", STEEL]]);
    world = new NetWorld({
      looks: async (userId) => looks.get(userId) ?? {},
      // Behind the cup's whole extension, as in the server.
      extension: (tables) => cupGateway(tables, { connected: () => undefined, message: () => undefined, disconnected: () => undefined })
    });
  });

  /** The account saves another look: what the store does. */
  async function wear(userId: string, look: PublicLoadout): Promise<void> {
    looks.set(userId, look);
    await world.gateway.refreshLoadout(userId);
  }

  async function seated(people: readonly (string | null)[] = FOUR): Promise<{ clients: Client[]; key: cup.TableKey }> {
    const clients = await world.connectAll(people.filter((userId): userId is string => userId !== null));
    await settled();
    return { clients, key: world.open({ people }) };
  }

  it("is in the first message of a table for everyone at it; a bot and a person who is not here have none", async () => {
    const { clients } = await seated(["ann", "ben", null, null]);
    expect(clients.map((client) => client.tables().length)).toEqual([1, 1]);
    for (const client of clients) expect(worn(client.table()?.view)).toEqual([STEEL, undefined, "bot", "bot"]);
  });

  it("comes after the table when it is read after it: the table waits for no look", async () => {
    let answer = (): void => undefined;
    world = new NetWorld({ looks: (userId) => new Promise((resolve) => (userId === "ann" ? (answer = () => resolve(STEEL)) : resolve({}))) });
    const [ann, ben] = await world.connectAll(["ann", "ben"]);
    world.open();
    expect(worn(ben!.table()?.view)).toEqual([undefined, undefined, undefined, undefined]);
    answer();
    await settled();
    expect(worn(ben!.table()?.view)[0]).toEqual(STEEL);
    expect(worn(ann!.table()?.view)[0]).toEqual(STEEL);
  });

  it("changes for the seated and the watchers at once, once for all the player's tabs, and moves nothing of the match", async () => {
    const { clients, key } = await seated();
    await world.connect("ann");
    const fan = await world.connect("fan");
    await settled();
    fan.watch(key);
    world.clock.advance(DEAL_PAUSE);
    const ben = clients[1]!;
    const before = ben.table()!;
    const had = [ben.tables().length, fan.publics().length];
    const timer = world.clock.nextFireAt();

    await wear("ann", GOLD);

    expect([ben.tables().length, fan.publics().length]).toEqual([had[0]! + 1, had[1]! + 1]);
    expect(worn(ben.table()?.view)[0]).toEqual(GOLD);
    expect(worn(fan.watched()?.view)[0]).toEqual(GOLD);
    expect(ben.table()!.events).toEqual([]);
    expect(ben.table()!.view.game).toEqual(before.view.game);
    expect(ben.table()!.view.moment).toEqual(before.view.moment);
    expect(world.clock.nextFireAt()).toBe(timer);

    await wear("ann", GOLD);
    expect(ben.tables()).toHaveLength(had[0]! + 1);
  });

  it("is not repeated in the messages about play, and is in the message a connection that comes or watches is sent", async () => {
    const { clients, key } = await seated();
    const ben = clients[1]!;
    world.play(clients, () => ben.tables().filter((message) => message.events.length > 0).length > 12);
    for (const message of ben.tables()) {
      expect(worn(message.view)[0], `events: ${JSON.stringify(message.events)}`).toEqual(message.events.length > 0 ? undefined : STEEL);
    }

    const again = await world.connect("ben");
    expect(worn(again.table()?.view)[0]).toEqual(STEEL);
    const fan = await world.connect("fan");
    fan.watch(key);
    expect(worn(fan.watched()?.view)[0]).toEqual(STEEL);
  });

  it("stays while the player is away, and a change made meanwhile is shown as they come back", async () => {
    const { clients } = await seated();
    const [ann, ben] = clients;
    ann!.drop();
    expect(worn(ben!.table()?.view)[0]).toEqual(STEEL);
    await wear("ann", GOLD);
    await world.connect("ann", { inPlaceOf: ann! });
    await settled();
    expect(worn(ben!.table()?.view)[0]).toEqual(GOLD);
  });

  it("can be taken off again", async () => {
    const { clients } = await seated();
    await wear("ann", {});
    expect(worn(clients[1]!.table()?.view)[0]).toEqual({});
  });
});

describe("what a cup table writes down", () => {
  it("names no look, and the same match ends the same with one and without", () => {
    const plain = openTable();
    const dressed = openTable();
    dressed.table.setLoadout("ann", GOLD);
    expect(sightOf(dressed)).toContain("frame.gold-casino");

    expect(playOut(dressed)).toEqual(playOut(plain));
    expect(dressed.checkpoints).toEqual(plain.checkpoints);
    expect(dressed.checkpoints.length).toBeGreaterThan(0);
    expect(JSON.stringify([dressed.checkpoints, dressed.results])).not.toContain("frame.");
  });
});
