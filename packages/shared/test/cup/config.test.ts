import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";

describe("CUP_CONFIG", () => {
  it("holds the published numbers of the Weekly Cup rules", () => {
    expect(CUP_CONFIG).toEqual({
      entryFee: 20_000,
      guarantee: 200_000,
      minField: 9,
      tableSize: 4,
      roundsPerMatch: 3,
      moveClockMs: 12_000,
      reserveMs: 45_000,
      stageLimitMs: 10 * 60_000,
      hardLimitExtraMs: 3 * 60_000,
      gapMs: 60_000,
      checkInWindowMs: 15 * 60_000,
      startGraceMs: 10 * 60_000,
      recoveryLimitMs: 10 * 60_000,
      prizeWeights: [50, 25, 15, 10],
      schedule: { weekday: 6, hour: 20, minute: 0, timeZone: "Europe/Riga" }
    });
  });

  it("pays every seat of the final table and the weights are percentages", () => {
    expect(CUP_CONFIG.prizeWeights).toHaveLength(CUP_CONFIG.tableSize);
    expect(CUP_CONFIG.prizeWeights.reduce((sum, weight) => sum + weight, 0)).toBe(100);
  });

  it("cannot be changed at run time, at any depth", () => {
    const writable = CUP_CONFIG as unknown as {
      entryFee: number;
      prizeWeights: number[];
      schedule: { hour: number };
    };
    expect(() => {
      writable.entryFee = 1;
    }).toThrow(TypeError);
    expect(() => {
      writable.prizeWeights[0] = 100;
    }).toThrow(TypeError);
    expect(() => {
      writable.schedule.hour = 3;
    }).toThrow(TypeError);
    expect(CUP_CONFIG.entryFee).toBe(20_000);
  });
});
