import { describe, expect, it } from "vitest";

import { actionOf } from "../../src/league/actions.js";

// That each word is written as it is read, whole games prove (`leagueTable.test.ts`). These lie in the database.
describe("the words a run is kept in", () => {
  it("tell a bid, a tile, and the number a tile was led as", () => {
    expect(actionOf("b0")).toEqual({ type: "bid", bid: 0 });
    expect(actionOf("b7")).toEqual({ type: "bid", bid: 7 });
    expect(actionOf("m65")).toEqual({ type: "move", tile: { side1: 6, side2: 5 } });
    expect(actionOf("m50:0")).toEqual({ type: "move", tile: { side1: 5, side2: 0 }, declaredNumber: 0 });
  });

  it.each(["", "b", "b8", "b33", "m6", "m67", "m654", "m65:", "m65:7", " b3", "b3 ", "b3\n", "x3", "e1"])("%j is none of them", (word) => {
    expect(() => actionOf(word)).toThrow("no action");
  });
});
