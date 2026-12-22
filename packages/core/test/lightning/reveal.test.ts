import { describe, expect, it } from "vitest";

import {
  chargeHands,
  chargedTile,
  clearLightning,
  createLightning,
  getFullSet,
  lightningViolations,
  parseLightningSetup,
  strike,
  tileKey,
  type DominoTile,
  type LightningState
} from "../../src";

/** The rules of Lightning by themselves: hands in, a charge or a revealed tile out. */

type FourHands = readonly DominoTile[][];

const FULL = getFullSet();
/** Seven tiles each, in the order of the set. */
const DEALT: FourHands = [0, 1, 2, 3].map((seat) => FULL.slice(seat * 7, seat * 7 + 7));

function owned(seed: string, seats: readonly (0 | 1 | 2 | 3)[], rounds = 1): LightningState {
  const lightning = createLightning({ seed, seats }, rounds);
  if (lightning === undefined) throw new Error("expected an owner");
  return lightning;
}

function without(hands: FourHands, tile: DominoTile): FourHands {
  return hands.map((hand) => hand.filter((held) => tileKey(held) !== tileKey(tile)));
}

/** The seat plays its charged tile; what the table looks like after it. */
function playCharged(lightning: LightningState, seat: number, hands: FourHands, round = 1) {
  const tile = chargedTile(lightning, seat);
  if (tile === undefined) throw new Error(`seat ${seat} has no charged tile`);
  const left = without(hands, tile);
  return { ...strike(lightning, { round, seat, tile }, left), hands: left };
}

/** How often each key came up, and that none strays from an even share by more than `tolerance`. */
function expectEven(counts: ReadonlyMap<string, number>, expectedKeys: number, tolerance: number): void {
  const all = [...counts.values()];
  const share = all.reduce((sum, count) => sum + count, 0) / expectedKeys;
  expect(counts.size).toBe(expectedKeys);
  expect(Math.min(...all)).toBeGreaterThan(share * (1 - tolerance));
  expect(Math.max(...all)).toBeLessThan(share * (1 + tolerance));
}

function tally(keys: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

const seeds = (count: number): string[] => Array.from({ length: count }, (_unused, index) => `even-${index}`);

describe("who owns Lightning", () => {
  it("nobody: there is no Lightning in the game at all", () => {
    expect(createLightning(undefined, 7)).toBeUndefined();
    expect(createLightning({ seed: "s", seats: [] }, 7)).toBeUndefined();
  });

  it("takes seats 0 to 3, each once, in any order, and a seed that says something", () => {
    expect(parseLightningSetup({ seed: "s", seats: [3, 0] })).toEqual({ seed: "s", seats: [0, 3] });
    for (const wrong of [
      undefined,
      null,
      "s",
      {},
      { seed: "s" },
      { seats: [0] },
      { seed: " ", seats: [0] },
      { seed: "s", seats: [4] },
      { seed: "s", seats: ["0"] },
      { seed: "s", seats: [1, 1] }
    ]) {
      expect(parseLightningSetup(wrong)).toBeUndefined();
    }
  });
});

describe("the charged tile", () => {
  it("is one of the owner's own, only the owners have one, and the same seed gives the same", () => {
    const charged = chargeHands(owned("s", [1, 3]), 1, DEALT);
    expect(DEALT[1]).toContainEqual(chargedTile(charged, 1));
    expect(DEALT[3]).toContainEqual(chargedTile(charged, 3));
    expect([chargedTile(charged, 0), chargedTile(charged, 2)]).toEqual([undefined, undefined]);
    expect(chargeHands(owned("s", [1, 3]), 1, DEALT)).toEqual(charged);
  });

  it("does not depend on who else owns Lightning", () => {
    const alone = chargeHands(owned("s", [2]), 1, DEALT);
    const all = chargeHands(owned("s", [0, 1, 2, 3]), 1, DEALT);
    expect(chargedTile(all, 2)).toEqual(chargedTile(alone, 2));
  });

  it("is every tile of the hand equally often", () => {
    const picks = seeds(7000).map((seed) => tileKey(chargedTile(chargeHands(owned(seed, [2]), 1, DEALT), 2)!));
    expectEven(tally(picks), 7, 0.15);
  });

  it("comes in every round of the game equally often, and in one of them only", () => {
    const rounds = [1, 2, 3, 4, 5];
    const picks = seeds(5000).map((seed) => {
      const lightning = owned(seed, [0], rounds.length);
      const first = rounds.find((round) => chargedTile(chargeHands(lightning, round, DEALT), 0) !== undefined);
      return String(first);
    });
    expectEven(tally(picks), rounds.length, 0.15);
  });

  it("left unplayed, is another random tile of the next hand", () => {
    const lightning = clearLightning(chargeHands(owned("s", [0]), 1, DEALT));
    expect(chargedTile(lightning, 0)).toBeUndefined();
    const picks = Array.from({ length: 40 }, (_unused, index) =>
      tileKey(chargedTile(chargeHands(lightning, index + 2, DEALT), 0)!)
    );
    expect(new Set(picks).size).toBe(7);
  });
});

describe("the strike", () => {
  it("shows one tile of another seat, spends the charge, and the same seed shows the same", () => {
    const charged = chargeHands(owned("s", [1]), 1, DEALT);
    const struck = playCharged(charged, 1, DEALT);
    const { seat, targetSeat, tile } = struck.hit!;
    expect(seat).toBe(1);
    expect(targetSeat).not.toBe(1);
    expect(DEALT[targetSeat]).toContainEqual(tile);
    expect(struck.lightning.revealed).toEqual([{ seat: targetSeat, tile }]);
    expect(struck.lightning.charges).toEqual([]);
    expect(playCharged(charged, 1, DEALT)).toEqual(struck);
  });

  it("does not come from any other tile", () => {
    const charged = chargeHands(owned("s", [1]), 1, DEALT);
    const plain = DEALT[1]!.find((tile) => tileKey(tile) !== tileKey(chargedTile(charged, 1)!))!;
    const struck = strike(charged, { round: 1, seat: 1, tile: plain }, without(DEALT, plain));
    expect(struck.hit).toBeUndefined();
    expect(struck.lightning).toEqual(charged);
  });

  it("knows the charged tile whichever way round it is played", () => {
    const charged = chargeHands(owned("s", [1]), 1, DEALT);
    const { side1, side2 } = chargedTile(charged, 1)!;
    const turned = { side1: side2, side2: side1 };
    expect(strike(charged, { round: 1, seat: 1, tile: turned }, without(DEALT, turned)).hit).toBeDefined();
  });

  it("falls on every hidden tile equally often, however many each seat still holds", () => {
    const uneven: FourHands = [DEALT[0]!.slice(0, 1), DEALT[1]!, DEALT[2]!.slice(0, 2), DEALT[3]!.slice(0, 5)];
    const picks = seeds(8000).map((seed) => {
      const { hit } = playCharged(chargeHands(owned(seed, [1]), 1, uneven), 1, uneven);
      return `${hit!.targetSeat}:${tileKey(hit!.tile)}`;
    });
    expectEven(tally(picks), 8, 0.15);
  });

  it("never shows a tile twice: one after another the owners uncover different ones", () => {
    let lightning = chargeHands(owned("four", [0, 1, 2, 3]), 1, DEALT);
    let hands: FourHands = DEALT;
    const hits: string[] = [];
    for (const seat of [0, 1, 2, 3]) {
      const struck = playCharged(lightning, seat, hands);
      ({ lightning, hands } = struck);
      hits.push(tileKey(struck.hit!.tile));
      expect(struck.hit!.targetSeat).not.toBe(seat);
    }
    expect(new Set(hits).size).toBe(4);
  });

  it("picks what it always picked for a seed: a stored game has to replay to the same tiles", () => {
    let lightning = chargeHands(owned("stored", [0, 1, 2, 3], 3), 3, DEALT);
    let hands: FourHands = DEALT;
    const picks = [0, 1, 2, 3].map((seat) => {
      const from = lightning.charges.find((charge) => charge.seat === seat)!.fromRound;
      const charged = tileKey(chargedTile(lightning, seat)!);
      const struck = playCharged(lightning, seat, hands, 3);
      ({ lightning, hands } = struck);
      return `from ${from}: ${charged} shows ${tileKey(struck.hit!.tile)} of ${struck.hit!.targetSeat}`;
    });
    expect(picks).toEqual([
      "from 1: 0-5 shows 1-4 of 1",
      "from 3: 1-1 shows 0-0 of 0",
      "from 2: 2-3 shows 5-6 of 3",
      "from 3: 4-5 shows 1-3 of 1"
    ]);
  });

  it("with nothing left to show shows nothing, and the charge is still spent", () => {
    const [mine, theirs] = [FULL[0]!, FULL[1]!];
    const last = chargeHands(owned("s", [0]), 1, [[mine], [], [], []]);
    const alone = playCharged(last, 0, [[mine], [], [], []]);
    expect(alone.hit).toBeUndefined();
    expect(alone.lightning).toMatchObject({ charges: [], revealed: [] });

    const open = { seat: 1, tile: theirs } as const;
    const seen = playCharged({ ...last, revealed: [open] }, 0, [[mine], [theirs], [], []]);
    expect(seen.hit).toBeUndefined();
    expect(seen.lightning).toMatchObject({ charges: [], revealed: [open] });
  });
});

describe("a revealed tile", () => {
  const struck = playCharged(chargeHands(owned("s", [0]), 1, DEALT), 0, DEALT);
  const open = struck.lightning.revealed[0]!;
  const { seat, tile } = open;

  it("is no longer listed once it is played", () => {
    const after = strike(struck.lightning, { round: 1, seat, tile }, without(struck.hands, tile));
    expect(after.lightning.revealed).toEqual([]);
  });

  it("is no longer listed once the round is over or new hands are dealt", () => {
    expect(clearLightning(struck.lightning).revealed).toEqual([]);
    expect(chargeHands(struck.lightning, 2, DEALT).revealed).toEqual([]);
  });

  it("must be in the hand it is listed for, as a charged tile must be in its owner's", () => {
    const charged = chargeHands(owned("s", [0]), 1, DEALT);
    expect(lightningViolations(charged, DEALT)).toEqual([]);
    expect(lightningViolations(struck.lightning, struck.hands)).toEqual([]);
    expect(lightningViolations(struck.lightning, without(struck.hands, tile))).toEqual([
      `a revealed tile of seat ${seat} is not in its hand.`
    ]);
    expect(lightningViolations(charged, without(DEALT, chargedTile(charged, 0)!))).toEqual([
      "the charged tile of seat 0 is not in its hand."
    ]);
    const twice = { ...struck.lightning, revealed: [open, open] };
    expect(lightningViolations(twice, struck.hands)).toEqual(["a tile is revealed twice."]);
    const doubled = { ...charged, charges: [...charged.charges, ...charged.charges] };
    expect(lightningViolations(doubled, DEALT)).toEqual(["a seat has more than one charge."]);
  });
});
