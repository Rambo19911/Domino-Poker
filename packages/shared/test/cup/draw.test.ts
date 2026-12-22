/// <reference types="node" />
import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { draw, type Table } from "../../src/cup/draw.js";
import { plan, type Stage } from "../../src/cup/plan.js";
import { keyed, keyOf } from "./keys.js";

const seedOf = (salt: number): Uint8Array => Uint8Array.from({ length: 32 }, (_, i) => (i * 29 + salt) & 0xff);
const SEED = seedOf(11);
const users = (count: number): string[] => Array.from({ length: count }, (_, i) => `user-${i + 1}`);
const stageOf = (n: number, index: number): Stage => plan(n)[index]!;

const usersAt = (table: Table): string[] =>
  table.seats.flatMap((seat) => (seat.kind === "user" ? [seat.userId] : []));
const fillersAt = (table: Table): number => table.seats.filter((seat) => seat.kind === "filler").length;

/** The published recipe, done with a standard tool: order by HMAC, cut into tables. */
function recomputed(seed: Uint8Array, stageIndex: number, ids: readonly string[], sizes: readonly number[]) {
  const key = (id: string) => createHmac("sha256", seed).update(`draw|${stageIndex}|${keyOf(id)}`).digest("hex");
  const ordered = [...ids].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  let taken = 0;
  return sizes.map((size) => ordered.slice(taken, (taken += size)));
}

describe("draw: heats", () => {
  it("seats 9 players at 3 tables of three people and one bot", () => {
    const tables = draw(SEED, stageOf(9, 0), keyed(users(9)));

    expect(tables.map((table) => [table.stage, table.tableNo])).toEqual([
      [0, 1],
      [0, 2],
      [0, 3]
    ]);
    for (const table of tables) {
      expect(table.seats.map((seat) => seat.seat)).toEqual([0, 1, 2, 3]);
      expect(table.seats.map((seat) => seat.kind)).toEqual(["user", "user", "user", "filler"]);
      expect(table.seats[3]).toEqual({ kind: "filler", seat: 3 });
    }
    expect(tables.flatMap(usersAt).sort()).toEqual(users(9).sort());
  });

  it("orders the players by their draw key and fills the tables in that order", () => {
    const ids = users(9);
    expect(draw(SEED, stageOf(9, 0), keyed(ids)).map(usersAt)).toEqual(recomputed(SEED, 0, ids, [3, 3, 3]));
  });

  it("gives the first n mod T tables one more person: 22 players sit 4, 4, 4, 4, 3, 3", () => {
    const ids = users(22);
    const tables = draw(SEED, stageOf(22, 0), keyed(ids));

    expect(tables.map((table) => usersAt(table).length)).toEqual([4, 4, 4, 4, 3, 3]);
    expect(tables.map(fillersAt)).toEqual([0, 0, 0, 0, 1, 1]);
    expect(tables.map(usersAt)).toEqual(recomputed(SEED, 0, ids, [4, 4, 4, 4, 3, 3]));
  });

  it("splits 5 players 3 and 2, with bots in the remaining seats", () => {
    const tables = draw(SEED, stageOf(5, 0), keyed(users(5)));

    expect(tables.map((table) => usersAt(table).length)).toEqual([3, 2]);
    expect(tables.map(fillersAt)).toEqual([1, 2]);
    expect(tables[1]!.seats.map((seat) => seat.kind)).toEqual(["user", "user", "filler", "filler"]);
  });

  it("seats no bot when the field fills the tables: 100 players, 25 tables of four", () => {
    const tables = draw(SEED, stageOf(100, 0), keyed(users(100)));

    expect(tables).toHaveLength(25);
    expect(tables.every((table) => usersAt(table).length === 4)).toBe(true);
    expect(new Set(tables.flatMap(usersAt)).size).toBe(100);
  });
});

describe("draw: later stages", () => {
  it("seats the 8 semifinalists of a 22-player cup at two full tables", () => {
    const ids = users(8);
    const tables = draw(SEED, stageOf(22, 1), keyed(ids));

    expect(tables.map((table) => [table.stage, table.tableNo, fillersAt(table)])).toEqual([
      [1, 1, 0],
      [1, 2, 0]
    ]);
    expect(tables.map(usersAt)).toEqual(recomputed(SEED, 1, ids, [4, 4]));
  });

  it("is a new draw at every stage: the same four people are ordered afresh", () => {
    const ids = users(4);
    const order = (stage: Stage) => usersAt(draw(SEED, stage, keyed(ids))[0]!);
    const orders = [stageOf(22, 2), stageOf(100, 3), stageOf(298, 4)].map(order);

    expect(orders[0]).toEqual(recomputed(SEED, 2, ids, [4])[0]);
    expect(orders[1]).toEqual(recomputed(SEED, 3, ids, [4])[0]);
    expect(orders[2]).toEqual(recomputed(SEED, 4, ids, [4])[0]);
    expect(new Set(orders.map((o) => o.join())).size).toBeGreaterThan(1);
  });

  it("fills a final of three players with one bot", () => {
    const [table, ...rest] = draw(SEED, stageOf(3, 0), keyed(users(3)));

    expect(rest).toEqual([]);
    expect(usersAt(table!).sort()).toEqual(users(3).sort());
    expect(table!.seats[3]).toEqual({ kind: "filler", seat: 3 });
  });
});

describe("draw: fairness of the order", () => {
  it("does not depend on the order the players are listed in", () => {
    const ids = users(23);
    const stage = stageOf(23, 0);
    const expected = draw(SEED, stage, keyed(ids));

    expect(draw(SEED, stage, keyed([...ids].reverse()))).toEqual(expected);
    expect(draw(SEED, stage, keyed([...ids.slice(7), ...ids.slice(0, 7)]))).toEqual(expected);
  });

  it("is the same for the same seed and different for another seed", () => {
    const ids = users(23);
    const stage = stageOf(23, 0);

    expect(draw(seedOf(11), stage, keyed(ids))).toEqual(draw(SEED, stage, keyed(ids)));
    expect(draw(seedOf(12), stage, keyed(ids))).not.toEqual(draw(SEED, stage, keyed(ids)));
  });
});
