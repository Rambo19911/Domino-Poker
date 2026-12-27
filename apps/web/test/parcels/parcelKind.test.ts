import { describe, expect, it } from "vitest";

import { parcelKind } from "../../lib/parcels/parcelKind";

describe("what a reward is wrapped in", () => {
  it.each([
    [1, "small"],
    [9_999, "small"],
    [10_000, "club"],
    [99_999, "club"],
    [100_000, "casket"],
    [2_000_000_000, "casket"]
  ])("%i coins: %s", (coins, kind) => {
    expect(parcelKind({ coins })).toBe(kind);
    expect(parcelKind({ coins, item: null })).toBe(kind);
  });

  it("a thing that stays is an egg, whatever coins come with it", () => {
    expect(parcelKind({ item: { name: "Frozen Crest" } })).toBe("egg");
    expect(parcelKind({ item: "title.king", coins: 500_000 })).toBe("egg");
  });
});
