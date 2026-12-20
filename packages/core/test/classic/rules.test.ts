import { describe, expect, it } from "vitest";

import { CLASSIC_CONFIG } from "../../src/classic";

/**
 * 1. slānis: zelta gadījumi (04. daļa §1). Katrs tests sākas ar noteikuma numuru no
 * 01. daļas (`R5 …`). Testi izsauc dzinēju tāpat kā serveris (`startClassicMatch`,
 * `applyClassicCommand`) un pārbauda to, ko redz spēlētājs: stāvokli, notikumus, kļūdas.
 */

describe("CLASSIC_CONFIG", () => {
  it("pins every number the rules and the rooms read from it", () => {
    expect(CLASSIC_CONFIG).toEqual({
      handSize: 7,
      openingTile: { side1: 6, side2: 6 },
      target: { min: 50, max: 300, step: 50, default: 100 },
      turnMs: 20_000,
      countdownMs: 10_000,
      rematchCountdownMs: 20_000,
      passPauseMs: 1_500,
      roundPauseMs: 8_000,
      idleMarkAfterTimeouts: 3
    });
  });

  it("cannot be changed at run time", () => {
    expect(Object.isFrozen(CLASSIC_CONFIG)).toBe(true);
    expect(Object.isFrozen(CLASSIC_CONFIG.target)).toBe(true);
    expect(Object.isFrozen(CLASSIC_CONFIG.openingTile)).toBe(true);
  });
});
