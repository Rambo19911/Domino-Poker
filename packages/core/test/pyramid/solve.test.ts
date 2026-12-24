import { describe, expect, it } from "vitest";
import { dealFrom, solve, type Pockets } from "../../src/pyramid";
import golden from "./golden.json";
import { dealOf, playSolution } from "./helpers";

describe("solve", () => {
  it.each(golden.solves.filter(({ par }) => par !== null))(
    "$seed with $pockets pockets is cleared with $par parks",
    ({ deal, pockets, par }) => {
      expect(playSolution(dealOf(deal), pockets as Pockets)).toEqual({ par, status: "cleared", parks: par, error: null });
    }
  );

  it.each(golden.solves.filter(({ par }) => par === null))(
    "$seed with $pockets pockets can not be cleared",
    ({ deal, pockets }) => {
      expect(solve(dealOf(deal), pockets as Pockets)).toBeNull();
    }
  );

  it("throws on a deal with a tile missing", () => {
    expect(() => solve(dealFrom("golden:0").slice(0, 27), 2)).toThrow("position 27");
  });
});
