import { describe, expect, it } from "vitest";

import { hex, openTable, playWith, restoreTable, SEED, type TableOptions, type World } from "../cup/tableWorld.js";

/** Lightning at a table of the cup that is rebuilt after a restart: the checkpoint says whose charge is left, and no more. */

const OWNERS: TableOptions = { lightningSeats: [0, 1, 2, 3] };
const PLAYERS = ["ann", "ben"];

type Json = Record<string, unknown>;

const isOver = (world: World) => (): boolean => world.table.state() === "complete";

/** What Lightning did, in order: who struck whom, and which tile it turned up. */
const struck = (world: World): unknown[] =>
  world.updates.flatMap(({ events }) => events.map(({ event }) => event)).flatMap((event) => (event.type === "TILE_REVEALED" ? [[event.seat, event.targetSeat, event.tile]] : []));

function checkpointAfter(world: World, rounds: number): Json {
  playWith(world, PLAYERS, () => world.checkpoints.length === rounds);
  return JSON.parse(JSON.stringify(world.checkpoints[rounds - 1])) as Json;
}

const gameOf = (checkpoint: Json): Json => checkpoint.game as Json;

describe("Lightning at a cup table that is rebuilt", () => {
  const whole = openTable(OWNERS);
  playWith(whole, PLAYERS, isOver(whole));

  it("every owner strikes once in a match", () => {
    expect(struck(whole)).toHaveLength(4);
  });

  it.each([1, 2])("after round %i it goes on exactly as if nothing had happened: a spent charge does not come back", (rounds) => {
    const before = openTable(OWNERS);
    const checkpoint = checkpointAfter(before, rounds);
    // Some charges are spent and some are not, or the test would show nothing.
    expect(struck(before).length + (gameOf(checkpoint).charges as unknown[]).length).toBe(4);
    before.table.dispose();

    const rebuilt = restoreTable(JSON.stringify(checkpoint), OWNERS);
    playWith(rebuilt, PLAYERS, isOver(rebuilt));

    expect([...struck(before), ...struck(rebuilt)]).toEqual(struck(whole));
    expect(rebuilt.table.result()).toEqual(whole.table.result());
  });

  it("the checkpoint names the charges still to come by seat and round: no seed and no tile", () => {
    const checkpoint = checkpointAfter(openTable(OWNERS), 1);
    const { charges } = gameOf(checkpoint) as { charges: Json[] };

    expect(charges.length).toBeGreaterThan(0);
    for (const charge of charges) {
      expect(Object.keys(charge).sort()).toEqual(["fromRound", "seat"]);
      expect(charge.fromRound).toBeGreaterThan(1);
    }
    const text = JSON.stringify(checkpoint);
    expect(text).not.toContain(hex(SEED));
    expect(text).not.toMatch(/lightning|"seed"|revealed|chargedTile/u);
  });

  it("a table without owners writes the checkpoint it always wrote", () => {
    expect(gameOf(checkpointAfter(openTable(), 1))).not.toHaveProperty("charges");
  });

  it("a checkpoint from before Lightning still opens, and nobody at its table has a charge", () => {
    const old = checkpointAfter(openTable(), 1);
    const rebuilt = restoreTable(JSON.stringify(old), OWNERS);
    playWith(rebuilt, PLAYERS, isOver(rebuilt));

    expect(struck(rebuilt)).toEqual([]);
    expect(rebuilt.table.result()).toBeDefined();
  });

  it.each<[string, (game: Json) => void]>([
    ["with a seed", (game) => { game.lightning = { seed: "x", charges: [], revealed: [] }; }],
    ["with a charged tile", (game) => { game.charges = [{ seat: 0, fromRound: 2, tile: { side1: 0, side2: 1 } }]; }],
    ["with two charges of one seat", (game) => { game.charges = [{ seat: 0, fromRound: 2 }, { seat: 0, fromRound: 3 }]; }],
    ["with a charge of a round that is over", (game) => { game.charges = [{ seat: 0, fromRound: 1 }]; }],
    ["with a charge of a round that never comes", (game) => { game.charges = [{ seat: 0, fromRound: 4 }]; }],
    ["with a charge of a seat that does not exist", (game) => { game.charges = [{ seat: 4, fromRound: 2 }]; }]
  ])("refuses a checkpoint %s", (_what, change) => {
    const checkpoint = checkpointAfter(openTable(OWNERS), 1);
    change(gameOf(checkpoint));

    expect(() => restoreTable(JSON.stringify(checkpoint), OWNERS)).toThrow("not a valid checkpoint");
  });

  it("refuses a charge for a bot", () => {
    const options: TableOptions = { people: ["ann", "ben", "cid", null], lightningSeats: [0] };
    const checkpoint = checkpointAfter(openTable(options), 1);
    gameOf(checkpoint).charges = [{ seat: 3, fromRound: 2 }];

    expect(() => restoreTable(JSON.stringify(checkpoint), options)).toThrow("not a valid checkpoint");
  });
});
