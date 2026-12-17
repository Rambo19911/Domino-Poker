import { describe, expect, it } from "vitest";

import { tileKey } from "../../src/dominoTile";
import {
  createDealRng,
  createSeededRng,
  shuffleMultiplayerDominoSet
} from "../../src/multiplayer/determinism";

describe("multiplayer determinism", () => {
  it("produces a stable random sequence for the same seed", () => {
    const first = createSeededRng("room-1-round-1");
    const second = createSeededRng("room-1-round-1");

    expect(Array.from({ length: 8 }, () => first())).toEqual(
      Array.from({ length: 8 }, () => second())
    );
  });

  it("shuffles dominoes identically for the same seed", () => {
    const first = shuffleMultiplayerDominoSet("room-1-round-1").map(tileKey);
    const second = shuffleMultiplayerDominoSet("room-1-round-1").map(tileKey);

    expect(first).toEqual(second);
  });

  // Zelta vērtība: fiksē izdales plūsmu (SHA-256 skaitītāja režīms), lai saglabāto
  // maču atkārtošana no sēklas nemainītos nemanot.
  it("pins the seeded multiplayer shuffle order", () => {
    expect(shuffleMultiplayerDominoSet("room-1-round-1").map(tileKey)).toEqual([
      "1-6",
      "2-2",
      "0-4",
      "0-5",
      "0-6",
      "1-1",
      "6-6",
      "0-0",
      "0-1",
      "0-2",
      "0-3",
      "4-5",
      "4-6",
      "5-5",
      "5-6",
      "3-5",
      "3-6",
      "4-4",
      "2-6",
      "3-3",
      "3-4",
      "2-3",
      "2-4",
      "2-5",
      "1-2",
      "1-3",
      "1-4",
      "1-5"
    ]);
  });

  it("keeps a full unique domino set after deterministic shuffle", () => {
    const shuffled = shuffleMultiplayerDominoSet("room-1-round-1").map(tileKey);

    expect(shuffled).toHaveLength(28);
    expect(new Set(shuffled).size).toBe(28);
  });

  it("deals different decks for seeds that share a 32-bit hash", () => {
    // Šīs divas sēklas saduras vecajā 32 bitu FNV-1a hešā (abām 2634850434), tāpēc
    // agrāk deva identisku kavu: izdales telpa bija tikai 2^32 un pārlasāma.
    const first = shuffleMultiplayerDominoSet("seed-649864").map(tileKey);
    const second = shuffleMultiplayerDominoSet("seed-1617280").map(tileKey);

    expect(first).not.toEqual(second);
  });

  it("produces a stable deal sequence in [0, 1) for the same seed", () => {
    const first = createDealRng("room-1-round-1");
    const second = createDealRng("room-1-round-1");
    const values = Array.from({ length: 40 }, () => first());

    expect(values).toEqual(Array.from({ length: 40 }, () => second()));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(new Set(values).size).toBe(40);
  });

  it("gives unrelated deal sequences to seeds that differ by one character", () => {
    const first = createDealRng("room-1-round-1");
    const second = createDealRng("room-1-round-2");

    const shared = Array.from({ length: 40 }, () => first()).filter(
      (value, index) => value === Array.from({ length: 40 }, () => second())[index]
    );
    expect(shared).toEqual([]);
  });

  it("rejects empty multiplayer seeds", () => {
    expect(() => shuffleMultiplayerDominoSet("")).toThrow(
      "Multiplayer seed must not be empty."
    );
  });
});
