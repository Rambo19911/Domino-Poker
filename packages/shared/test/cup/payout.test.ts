import { createSeededRng } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { paidEntries, prizePool, prizes, splitPool } from "../../src/cup/payout.js";

const CUP_WEIGHTS = CUP_CONFIG.prizeWeights;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The rule in exact arithmetic: floor shares, whole remainder to 1st place. */
function exactSplit(pool: number, weights: readonly number[]): number[] {
  const total = BigInt(sum(weights));
  const shares = weights.map((weight) => (BigInt(pool) * BigInt(weight)) / total);
  shares[0]! += BigInt(pool) - shares.reduce((a, b) => a + b, 0n);
  return shares.map(Number);
}

describe("prizePool", () => {
  it("is the guarantee plus one entry fee per player of the field", () => {
    expect(prizePool(9)).toBe(380_000);
    expect(prizePool(100)).toBe(2_200_000);
    expect(prizePool(998)).toBe(200_000 + 998 * 20_000);
  });

  it("uses the fee and the guarantee a cup was created with when they are given", () => {
    expect(prizePool(9, { entryFee: 100, guarantee: 1_000 })).toBe(1_900);
    expect(prizePool(0, { entryFee: 100, guarantee: 1_000 })).toBe(1_000);
  });
});

describe("prizes: what the four places of the final get", () => {
  it("is the pool of those who paid, cut by the config's weights, champion first", () => {
    expect(prizes(9)).toEqual([190_000, 95_000, 57_000, 38_000]);
    expect(prizes(11)).toEqual([210_000, 105_000, 63_000, 42_000]);
    // Nobody has paid yet: the guarantee alone is played for.
    expect(prizes(0)).toEqual([100_000, 50_000, 30_000, 20_000]);
  });

  it("is cut from the pool of the cup's own fee and guarantee, and always adds up to it", () => {
    expect(prizes(9, { entryFee: 100, guarantee: 1_000 })).toEqual([950, 475, 285, 190]);
    // 1 003 coins: the floors are 501, 250, 150, 100, and the two coins left over go to the champion.
    expect(prizes(1, { entryFee: 3, guarantee: 1_000 })).toEqual([503, 250, 150, 100]);
    for (let paid = 0; paid <= 300; paid += 1) {
      const terms = { entryFee: 7, guarantee: 13 };
      expect(sum(prizes(paid, terms)), `paid ${paid}`).toBe(prizePool(paid, terms));
    }
  });
});

describe("splitPool", () => {
  it("pays 50 / 25 / 15 / 10 percent: the smallest cup gives its champion 190 000", () => {
    expect(splitPool(prizePool(9), CUP_WEIGHTS)).toEqual([190_000, 95_000, 57_000, 38_000]);
    expect(splitPool(prizePool(100), CUP_WEIGHTS)).toEqual([1_100_000, 550_000, 330_000, 220_000]);
  });

  it("gives the whole rounding remainder to 1st place", () => {
    // Floors are 51, 25, 15, 10: two coins are left over.
    expect(splitPool(103, CUP_WEIGHTS)).toEqual([53, 25, 15, 10]);
    // Floors are 3, 3, 3: one coin is left over.
    expect(splitPool(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(splitPool(1, CUP_WEIGHTS)).toEqual([1, 0, 0, 0]);
    expect(splitPool(0, CUP_WEIGHTS)).toEqual([0, 0, 0, 0]);
  });

  it("for every field from 1 to 2 000 pays whole coins that sum exactly to the pool", () => {
    for (let field = 1; field <= 2000; field += 1) {
      const pool = prizePool(field);
      const prizes = splitPool(pool, CUP_WEIGHTS);

      expect(sum(prizes), `field ${field}`).toBe(pool);
      expect(prizes, `field ${field}`).toEqual(CUP_WEIGHTS.map((weight) => (pool * weight) / 100));
      expect(prizes.every(Number.isInteger), `field ${field}`).toBe(true);
    }
  });

  it("tells from any one prize how many had paid, though fewer are left to count", () => {
    for (const terms of [CUP_CONFIG, { entryFee: 1, guarantee: 0 }, { entryFee: 7, guarantee: 13 }]) {
      for (const paid of [9, 12, 57]) {
        // A fee of one coin does not move every place's prize: then one that got as much is as good an answer.
        prizes(paid, terms).forEach((amount, index) => {
          expect(prizes(paidEntries(3, { place: index + 1, amount }, terms), terms)[index], `${paid} at ${terms.entryFee}`).toBe(amount);
        });
      }
    }
    expect(paidEntries(9, { place: 4, amount: prizes(12)[3]! })).toBe(12);
    expect(paidEntries(12, { place: 1, amount: prizes(12)[0]! })).toBe(12);
    expect(paidEntries(9, undefined)).toBe(9);
  });

  it("keeps the sum for awkward pools and other weights, and never pays a lower place more", () => {
    const pools = [0, 1, 2, 3, 7, 99, 101, 997, 1_000_003, 380_001, 2_199_999];
    const weightSets = [CUP_WEIGHTS, [1, 1, 1], [3, 2, 1], [7, 5, 3, 2, 1], [1]];
    for (const pool of pools) {
      for (const weights of weightSets) {
        const prizes = splitPool(pool, weights);

        expect(prizes, `${pool} by ${weights}`).toEqual(exactSplit(pool, weights));
        expect(sum(prizes), `${pool} by ${weights}`).toBe(pool);
        expect([...prizes].sort((a, b) => b - a), `${pool} by ${weights}`).toEqual(prizes);
      }
    }
  });

  it("agrees with exact arithmetic on 2 000 seeded pools", () => {
    const random = createSeededRng("cup-payout");
    for (let i = 0; i < 2000; i += 1) {
      const pool = Math.floor(random() * 50_000_000);
      expect(splitPool(pool, CUP_WEIGHTS), `pool ${pool}`).toEqual(exactSplit(pool, CUP_WEIGHTS));
    }
  });

  it("stays exact when pool times weight no longer fits a double", () => {
    // Multiplying first goes wrong here: for the largest safe pool less 11 it pays 4th place one coin short.
    for (let below = 0; below <= 100; below += 1) {
      const pool = Number.MAX_SAFE_INTEGER - below;
      for (const weights of [CUP_WEIGHTS, [7, 5, 3, 2, 1]]) {
        const prizes = splitPool(pool, weights);

        expect(prizes, `largest safe pool - ${below} by ${weights}`).toEqual(exactSplit(pool, weights));
        expect(prizes.reduce((total, prize) => total + BigInt(prize), 0n)).toBe(BigInt(pool));
      }
    }
  });
});
