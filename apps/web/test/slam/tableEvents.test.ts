import { describe, expect, it } from "vitest";

import type { TableMoment } from "../../lib/audio/tableMoment";
import { tableEvents } from "../../lib/slam/tableEvents";

const mid: TableMoment = { round: 2, tiles: 27, tricks: 6, over: null, countdown: null, fromStart: false };

describe("what of a table's step has an effect", () => {
  it("is the tile, its trick and the round's end, in this order", () => {
    expect(tableEvents(mid, { ...mid, tiles: 28, tricks: 7, over: "round" })).toEqual(["play", "trickEnd", "roundEnd"]);
    expect(tableEvents({ ...mid, tiles: 28, tricks: 7 }, { ...mid, tiles: 28, tricks: 7, over: "match" })).toEqual(["win"]);
    expect(tableEvents(mid, { ...mid, round: 3, tiles: 0, tricks: 0 })).toEqual(["deal"]);
  });

  it("is nothing at a page loaded again, for who joins midway, after a gap, and for a drawing of the same", () => {
    expect(tableEvents(null, mid)).toEqual([]);
    expect(tableEvents({ ...mid, tiles: 20, tricks: 5 }, mid)).toEqual([]);
    expect(tableEvents(mid, { ...mid })).toEqual([]);
  });

  it("is nothing for the seconds before a start", () => {
    expect(tableEvents({ ...mid, countdown: 4 }, { ...mid, countdown: 3 })).toEqual([]);
  });
});
