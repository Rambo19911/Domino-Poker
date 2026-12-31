import { describe, expect, it } from "vitest";

import { SWITCH_KEYS, SWITCHES } from "../src/index.js";

describe("the switches of the parts of the game", () => {
  // A renamed key would leave its row in every database behind: a part that is switched off would come on by itself.
  it("keep every key that has been given out, and tell the admin of each what players see when it is off", () => {
    expect(SWITCH_KEYS).toEqual(expect.arrayContaining(["social", "inviteBonus", "teams", "teamPayouts", "privateTranslate", "crystal", "crystalEye", "league", "analyst", "puzzles", "letters"]));
    for (const key of SWITCH_KEYS) expect(SWITCHES[key]).toMatch(/^[A-Z].{10,}[^.]$/u);
  });
});
