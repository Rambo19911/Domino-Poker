import { describe, expect, it } from "vitest";
import { replay, type Deal, type Pockets } from "../../src/pyramid";
import golden from "./golden.json";

/** The golden file names a tile by its two sides, "2-5". */
function dealOf(keys: readonly string[]): Deal {
  return keys.map((key) => ({ side1: Number(key[0]), side2: Number(key[2]) }));
}

describe("replay", () => {
  it.each(golden.replays)("$name", ({ deal, pockets, moves, expect: expected }) => {
    const { error, ...position } = expected;

    expect(replay(dealOf(deal), pockets as Pockets, moves)).toEqual({ position, error });
  });

  it("is no dead end while 0-0 can still go alone, with full pockets and no pair", () => {
    const deal = dealOf(golden.replays[0]!.deal);
    const { position } = replay(deal, 2, ["m22+24", "m23+27", "p16", "p17"]);

    expect(position).toMatchObject({ free: [11, 21, 25, 26], slots: [16, 17], status: "playing" });
  });

  it("refuses a pair whose second tile is covered", () => {
    const deal = dealOf(golden.replays[0]!.deal);

    expect(replay(deal, 2, ["m22+5"]).error).toEqual({ at: 0, code: "covered" });
  });

  it("refuses a pair whose second tile goes alone", () => {
    const deal = dealOf(golden.replays[0]!.deal);

    expect(replay(deal, 2, ["m22+21"]).error).toEqual({ at: 0, code: "goes_alone" });
  });

  it("is not cleared while tiles wait in the pockets", () => {
    const deal = dealOf(golden.replays[0]!.deal);
    const moves =
      "m27+23 m22+24 t21 m17+15 p16 m10+11 m6+25 p26 m20+19 m14+26 p18 m16+12 m13+7 m3+9 p8 m4+5 m18+2 p1 t0";
    const { position, error } = replay(deal, 2, moves.split(" "));

    expect(error).toBeNull();
    expect(position).toMatchObject({ left: [], slots: [8, 1], status: "playing" });
  });

  it("is no dead end while a free tile makes 12 with a parked one", () => {
    const deal = dealOf(golden.replays[0]!.deal);
    const { position, error } = replay(deal, 1, ["t21", "p24", "m27+23"]);

    expect(error).toBeNull();
    expect(position).toMatchObject({ slots: [24], status: "playing" });
  });

  it("throws when a move names a tile that a broken deal does not have", () => {
    const deal = dealOf(golden.replays[0]!.deal).slice(0, 27);

    expect(() => replay(deal, 2, ["p27"])).toThrow("position 27");
  });
});
