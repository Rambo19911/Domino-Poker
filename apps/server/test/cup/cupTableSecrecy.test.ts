import { cup } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { CupTableInput } from "../../src/cup/CupTableHost.js";
import { isOver, keyOf, NetWorld, type Client } from "./netWorld.js";
import { expectedDeal, FOUR, hex, MOVE_CLOCK, tilesIn, type Tile } from "./tableWorld.js";

/**
 * What nobody may be sent: a tile another seat still holds, the cup's seed, a
 * deal's seed. Every frame sent to every connection through whole matches is
 * checked here, against what the deals were: the deals are recomputed from the
 * seed, as the server made them, and never read from a frame.
 */

type Sent = NetWorld["sent"][number];

/** A tile as a name that does not depend on which side is written first. */
const nameOf = (tile: Tile): string => [tile.side1, tile.side2].sort().join("-");
const namesIn = (value: unknown): string[] => tilesIn(value).map((name) => name.split("-").sort().join("-"));

/** Everything a table is dealt from and ranked by, in every way it could be written into JSON. */
function secretsOf(input: CupTableInput): string[] {
  const { stage, tableNo, seats } = input.table;
  const seed = Buffer.from(input.masterSeed);
  const dealSeeds = Array.from({ length: input.rounds }, (_, index) => index + 1).flatMap((round) =>
    Array.from({ length: input.dealAttempt + 2 }, (_, attempt) => cup.dealSeed(input.masterSeed, stage, tableNo, round, attempt))
  );
  const tieKeys = seats.flatMap((seat) => (seat.kind === "user" ? [cup.tieKey(input.masterSeed, stage, tableNo, seat.userId)] : []));
  return [
    hex(input.masterSeed),
    hex(input.masterSeed).toUpperCase(),
    seed.toString("base64"),
    seed.toString("base64url"),
    Array.from(input.masterSeed).join(","),
    JSON.stringify(input.masterSeed).slice(1, -1),
    ...dealSeeds,
    ...tieKeys
  ];
}

/**
 * Checks one frame as it was sent. Returns how many tiles were hidden from the
 * connection it was sent to at that instant, so a test can prove it looked
 * while there was something to hide.
 */
function hiddenFrom(to: { readonly userId: string | undefined }, payload: string, tables: readonly CupTableInput[]): number {
  for (const table of tables) {
    for (const secret of secretsOf(table)) {
      expect(payload.includes(secret), "a frame holds a seed, a deal's seed or a tie key").toBe(false);
    }
  }
  const frame = JSON.parse(payload) as { readonly type: string };
  if (frame.type !== "CUP_TABLE") {
    expect(namesIn(frame), `a ${frame.type} frame holds a tile`).toEqual([]);
    if (frame.type.startsWith(cup.CUP_MESSAGE_PREFIX)) {
      expect(cup.tableServerMessageSchema.parse(frame)).toEqual(frame);
    }
    return 0;
  }
  const message = cup.tableServerMessageSchema.parse(frame) as cup.SeatTableMessage;
  expect(message, "a table message carries a field its schema does not name").toEqual(frame);
  const { view } = message;
  // The table as it was last opened before the frame was sent.
  const input = tables
    .filter((table) => table.cupId === view.cupId && table.table.stage === view.stage && table.table.tableNo === view.tableNo)
    .at(-1);
  const mine = input?.table.seats.find((seat) => seat.kind === "user" && seat.userId === to.userId);
  if (input === undefined || mine === undefined) {
    throw new Error(`A table message was sent to ${String(to.userId)}, who has no seat at it.`);
  }
  expect(view.you.seat).toBe(mine.seat);
  const shown = new Set(namesIn(frame));
  if (view.moment.kind === "countdown") {
    // Round 1 is dealt, and until the start nobody is shown a tile of it, their own included.
    expect([...shown]).toEqual([]);
    return 28;
  }
  const deal = expectedDeal(input, view.game.currentRound).map(nameOf);
  const dealtTo = (seat: number): string[] => deal.slice(seat * 7, seat * 7 + 7);
  const tricks = [...view.game.completedTricks.flat(), ...view.game.currentTrick];
  for (const played of tricks) {
    expect(dealtTo(played.playerIndex), "a tile was played by a seat it was not dealt to").toContain(nameOf(played.tile));
  }
  const played = new Set(tricks.map((entry) => nameOf(entry.tile)));
  expect(played.size).toBe(tricks.length);
  const heldBy = (seat: number): string[] => dealtTo(seat).filter((tile) => !played.has(tile));

  // The connection's own seat: exactly what it was dealt and has not played.
  expect(view.you.hand.map(nameOf).sort()).toEqual(heldBy(mine.seat).sort());
  let hidden = 0;
  for (const seat of [0, 1, 2, 3].filter((other) => other !== mine.seat)) {
    expect(view.seats[seat]!.handCount).toBe(heldBy(seat).length);
    expect(heldBy(seat).filter((tile) => shown.has(tile)), `a tile seat ${seat} still holds, sent to seat ${mine.seat}`).toEqual([]);
    hidden += heldBy(seat).length;
  }
  return hidden;
}

interface Looked {
  /** Frames checked, and how many of them were sent while tiles were hidden from their connection. */
  readonly frames: number;
  readonly withHiddenTiles: number;
  readonly connections: number;
}

/** Checks every frame the world sent to anyone. */
function lookAtEverything(world: NetWorld): Looked {
  let withHiddenTiles = 0;
  for (const sent of world.sent) {
    if (hiddenFrom(sent.to, sent.payload, world.inputs.slice(0, sent.tablesThen)) > 0) {
      withHiddenTiles += 1;
    }
  }
  // Nothing failed on the way: a failure inside a table is caught there and only logged.
  expect(world.logged).toEqual([]);
  return { frames: world.sent.length, withHiddenTiles, connections: new Set(world.sent.map((sent) => sent.to)).size };
}

const tricksSeen = (client: Client): number => client.table()?.view.game.completedTricks.length ?? 0;
const roundSeen = (client: Client): number => client.table()?.view.game.currentRound ?? 0;
const isTurnOf = (client: Client): boolean => {
  const view = client.table()?.view;
  return view !== undefined && view.game.turnId !== undefined && view.game.phase === "playing" && view.game.currentPlayerIndex === view.you.seat;
};
const controlSeen = (by: Client, seat: number): string => {
  const at = by.table()!.view.seats[seat]!;
  return at.kind === "user" ? at.control : "bot";
};

describe("what a connection is never sent, through whole matches", () => {
  it("four people: one never plays, one opens a second device, one reconnects in its turn, one leaves and comes back", async () => {
    const world = new NetWorld();
    const [ann, ben, cid, dan] = (await world.connectAll(FOUR)) as [Client, Client, Client, Client];
    const stranger = await world.connect("eve");
    const guest = await world.connect(undefined);
    const key = world.open({ startsIn: 20_000 });
    world.clock.advance(20_000);

    // Cid watches and never plays: the clock moves for the seat, and then the autopilot does.
    world.play([ann, ben, dan], () => tricksSeen(ann) >= 2);
    const tablet = await world.connect("ann");
    world.play([tablet, ben, dan], () => tricksSeen(ann) >= 4 && isTurnOf(ben));
    expect(controlSeen(ann, 2)).toBe("autopilot");

    // Ben's connection breaks in his turn; he is back with a third of the clock gone and plays the turn.
    world.clock.advance(MOVE_CLOCK / 3);
    ben.drop();
    const benAgain = await world.connect("ben");
    expect(isTurnOf(benAgain)).toBe(true);

    // Dan leaves for most of a round, then comes back and says so.
    dan.drop();
    world.play([ann, benAgain], () => roundSeen(ann) === 2 && tricksSeen(ann) >= 3);
    expect(controlSeen(ann, 3)).toBe("autopilot");
    const danAgain = await world.connect("dan");
    expect(danAgain.resume(key)).toMatchObject({ ok: true });
    // Something a seat may not ask for: it is told a code and nothing else.
    cid.say({ type: "CUP_TABLE_PEEK", requestId: "peek", table: key, seat: 0 });
    world.play([ann, tablet, benAgain, danAgain], () => isOver(ann));

    const looked = lookAtEverything(world);
    expect(looked.connections).toBe(9);
    expect(looked.withHiddenTiles).toBeGreaterThan(850);
    expect(world.sent.filter((sent) => sent.to === stranger || sent.to === guest).map((sent) => (JSON.parse(sent.payload) as { type: string }).type).filter((type) => type.startsWith("CUP_"))).toEqual([]);
    expect(world.sink.results[0]!.rounds).toHaveLength(3);
  });

  it.each<[string, readonly (string | null)[], readonly string[]]>([
    ["two people and two bots: one plays, one is left to the autopilot", ["ann", null, "cid", null], ["ann"]],
    ["one person and three bots", [null, "ben", null, null], ["ben"]],
    ["three people who never play, and a bot", ["ann", "ben", null, "dan"], []]
  ])("a heat of %s", async (_what, people, players) => {
    const world = new NetWorld();
    const names = people.filter((userId): userId is string => userId !== null);
    const clients = await world.connectAll(names);
    world.open({ people, startsIn: 5_000 });
    const playing = clients.filter((client) => players.includes(client.userId!));

    world.play(playing, () => roundSeen(clients[0]!) === 2 && tricksSeen(clients[0]!) >= 1);
    const second = await world.connect(names.at(-1));
    world.play(playing, () => isOver(clients[0]!));

    const looked = lookAtEverything(world);
    expect(looked.connections).toBe(names.length + 1);
    // Each connection was sent about 190 frames while the others held tiles.
    expect(looked.withHiddenTiles).toBeGreaterThan(names.length * 180);
    expect(second.tables().length).toBeGreaterThan(60);
  });

  it("a table that is lost in round 2 and rebuilt from its checkpoint with new deals", async () => {
    const world = new NetWorld();
    const before = await world.connectAll(FOUR);
    const key = world.open();
    world.play(before, () => roundSeen(before[0]!) === 2 && tricksSeen(before[0]!) >= 3);
    const held = before.map((client) => client.table()!.view.you.hand.map(nameOf));

    // The process dies: the table and every connection with it. It is rebuilt with the next deal attempt.
    world.tables.dispose(key);
    before.forEach((client) => client.drop());
    world.restore(world.sink.checkpoints[0]!, { dealAttempt: 1 });
    const after = await world.connectAll(FOUR);

    // Round 2 is dealt anew: nobody holds what they held, and the points of round 1 stand.
    expect(after[0]!.table()!.view).toMatchObject({ ...keyOf(key), game: { currentRound: 2 }, moment: { kind: "dealing" } });
    after.forEach((client, seat) => {
      expect(client.table()!.view.you.hand).toHaveLength(7);
      expect(client.table()!.view.you.hand.map(nameOf)).not.toEqual(held[seat]);
    });
    world.play(after, () => isOver(after[0]!));

    const looked = lookAtEverything(world);
    expect(looked.connections).toBe(8);
    expect(looked.withHiddenTiles).toBeGreaterThan(700);
    expect(world.sink.results[0]!.rounds.map((round) => round.dealAttempt)).toEqual([0, 1, 1]);
  });

  it("a final", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    world.open({ stage: 3, tableNo: 1, rounds: 2 });

    world.play(clients.slice(0, 3), () => isOver(clients[0]!));

    expect(lookAtEverything(world).withHiddenTiles).toBeGreaterThan(450);
  });
});

describe("the check itself", () => {
  /** A real table message to ann in the middle of the first round, and the world it was sent in. */
  async function sample(): Promise<{ world: NetWorld; real: Sent; message: cup.SeatTableMessage }> {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    world.open();
    world.play(clients, () => tricksSeen(clients[0]!) >= 2);
    const real = world.sent.filter((sent) => sent.to === clients[0] && sent.payload.includes('"CUP_TABLE"')).at(-1)!;
    return { world, real, message: JSON.parse(real.payload) as cup.SeatTableMessage };
  }

  const check = (world: NetWorld, to: { readonly userId: string | undefined }, frame: unknown): number =>
    hiddenFrom(to, typeof frame === "string" ? frame : JSON.stringify(frame), world.inputs);

  it("passes the frame as it was sent, and counts what was hidden from it", async () => {
    const { world, real } = await sample();

    // Two tricks are played: 8 tiles of 28, so the three other seats hold 15.
    expect(check(world, real.to, real.payload)).toBe(15);
  });

  it.each<[string, (message: cup.SeatTableMessage, held: Tile, input: CupTableInput) => unknown]>([
    ["another seat's tile among the hints", (message, held) => ({ ...message, events: [{ type: "move", seat: 1, tile: held }] })],
    ["another seat's tile, written the other way round", (message, held) => ({ ...message, events: [{ type: "move", seat: 1, tile: { side1: held.side2, side2: held.side1 } }] })],
    ["another seat's tile in the hand", (message, held) => ({ ...message, view: { ...message.view, you: { ...message.view.you, hand: [...message.view.you.hand, held] } } })],
    ["another seat's tile in a trick, as if it were played", (message, held) => ({ ...message, view: { ...message.view, game: { ...message.view.game, currentTrick: [...message.view.game.currentTrick, { playerIndex: 1, tile: held }] } } })],
    ["another seat's whole view", (message) => ({ ...message, view: { ...message.view, you: { ...message.view.you, seat: 1 } } })],
    ["a field the schema does not name", (message) => ({ ...message, debug: true })],
    ["the seed", (message, _held, input) => ({ ...message, view: { ...message.view, cupId: hex(input.masterSeed) } })],
    ["the seed as bytes", (message, _held, input) => ({ ...message, note: Array.from(input.masterSeed) })],
    ["the seed as base64", (message, _held, input) => ({ ...message, note: Buffer.from(input.masterSeed).toString("base64") })],
    ["the seed of a later deal", (message, _held, input) => ({ ...message, note: cup.dealSeed(input.masterSeed, input.table.stage, input.table.tableNo, 3, 0) })],
    ["the seed of the deal after a recovery", (message, _held, input) => ({ ...message, note: cup.dealSeed(input.masterSeed, input.table.stage, input.table.tableNo, 1, 1) })],
    ["a tie key", (message, _held, input) => ({ ...message, note: cup.tieKey(input.masterSeed, input.table.stage, input.table.tableNo, "ben") })]
  ])("fails a table message with %s", async (_what, doctor) => {
    const { world, real, message } = await sample();
    const input = world.inputs[0]!;
    const held = expectedDeal(input, 1)
      .slice(7, 14)
      .find((tile) => !namesIn(message).includes(nameOf(tile)))!;

    expect(() => check(world, real.to, doctor(message, held, input))).toThrow();
  });

  it("fails a tile or a seed in any other frame, and a table message sent to someone without a seat", async () => {
    const { world, real, message } = await sample();
    const input = world.inputs[0]!;

    expect(check(world, real.to, { type: "CUP_TABLE_REPLY", requestId: "r", ok: true })).toBe(0);
    expect(() => check(world, real.to, { type: "CUP_TABLE_REPLY", requestId: "r", ok: true, tile: { side1: 1, side2: 2 } })).toThrow();
    expect(() => check(world, real.to, { type: "CUP_TABLE_REPLY", requestId: hex(input.masterSeed), ok: true })).toThrow();
    expect(() => check(world, real.to, { type: "LOBBY_STATE", rooms: [{ name: cup.dealSeed(input.masterSeed, 0, 7, 2, 0) }] })).toThrow();
    expect(() => check(world, real.to, { type: "ERROR", code: "X", tile: { side1: 0, side2: 0 } })).toThrow();
    expect(() => check(world, { userId: "eve" }, message)).toThrow(/no seat/);
    expect(() => check(world, { userId: undefined }, message)).toThrow(/no seat/);
  });
});

describe("how much a table sends", () => {
  it("a table message is under 4 kB, and a round is at most 70 of them", async () => {
    const world = new NetWorld();
    const clients = await world.connectAll(FOUR);
    world.open({ rounds: 2 });

    world.play(clients, () => isOver(clients[0]!));

    const told = clients[0]!.told();
    const sizes = told.map((frame) => Buffer.byteLength(frame));
    expect(Math.max(...sizes)).toBeLessThan(4096);
    expect(Math.min(...sizes)).toBeGreaterThan(1000);
    expect(told.length).toBeGreaterThan(2 * 60);
    expect(told.length).toBeLessThanOrEqual(2 * 70);
  });
});
