import { describe, expect, it } from "vitest";

import { CUP_CONFIG } from "../../src/cup/config.js";
import { controlAfter, PLAYER_IN_CONTROL, type SeatControl } from "../../src/cup/control.js";

const AUTOPILOT: SeatControl = { control: "autopilot" };
const oneTimeout: SeatControl = { control: "player", timeoutsInARow: 1 };

describe("who makes a seat's moves", () => {
  it("a seat starts with its player in control and no timeouts behind it", () => {
    expect(PLAYER_IN_CONTROL).toEqual({ control: "player", timeoutsInARow: 0 });
  });

  it("the rules promise autopilot after two timeouts in a row", () => {
    expect(CUP_CONFIG.timeoutsToAutopilot).toBe(2);
  });

  it("one timeout leaves the player in control and is remembered", () => {
    expect(controlAfter(PLAYER_IN_CONTROL, "timed_out")).toEqual(oneTimeout);
  });

  it("the second timeout in a row hands the seat to the autopilot", () => {
    expect(controlAfter(oneTimeout, "timed_out")).toEqual(AUTOPILOT);
  });

  it("a move of the player's own between two timeouts starts the count again", () => {
    const moved = controlAfter(oneTimeout, "commanded");
    expect(moved).toEqual(PLAYER_IN_CONTROL);
    expect(controlAfter(moved, "timed_out")).toEqual(oneTimeout);
  });

  it("a valid command takes the seat back from the autopilot", () => {
    expect(controlAfter(AUTOPILOT, "commanded")).toEqual(PLAYER_IN_CONTROL);
  });

  it("asking to resume takes the seat back from the autopilot", () => {
    expect(controlAfter(AUTOPILOT, "resumed")).toEqual(PLAYER_IN_CONTROL);
  });

  it("asking to resume while in control forgets the timeout behind it", () => {
    expect(controlAfter(oneTimeout, "resumed")).toEqual(PLAYER_IN_CONTROL);
  });

  it("an autopilot seat stays on autopilot whatever the clock does", () => {
    expect(controlAfter(AUTOPILOT, "timed_out")).toEqual(AUTOPILOT);
  });

  it("never changes the seat it was given", () => {
    const seat: SeatControl = Object.freeze({ control: "player", timeoutsInARow: 1 });
    expect(() => controlAfter(seat, "timed_out")).not.toThrow();
    expect(seat).toEqual(oneTimeout);
  });
});
