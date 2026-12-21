import { describe, expect, it } from "vitest";

import { branchDrawings, plateBox } from "../components/wheelBranch";

/** The wheel's right branch is the left one's mirror image; its numbers are the prototype's. */
describe("a branch of the wheel", () => {
  it("is drawn on the right where the prototype has it", () => {
    expect(branchDrawings("right")).toEqual([
      { size: "wide", cx: 598, r: 80, ringR: 71, shaftStart: 360, shaftEnd: 509, orbit: "M 545.1 65.6 A 348 348 0 0 1 545.1 434.4" },
      { size: "narrow", cx: 578, r: 62, ringR: 53, shaftStart: 360, shaftEnd: 507, orbit: "M 528.2 76.2 A 328 328 0 0 1 528.2 423.8" },
      { size: "tight", cx: 551, r: 45, ringR: 36, shaftStart: 360, shaftEnd: 502, orbit: "M 505.3 90.5 A 301 301 0 0 1 505.3 409.5" }
    ]);
  });

  it("mirrors the left one about the wheel's centre", () => {
    const left = branchDrawings("left");
    const right = branchDrawings("right");
    expect(right.map((plate) => [plate.size, plate.r, 500 - plate.cx, 500 - plate.shaftStart, 500 - plate.shaftEnd])).toEqual(
      left.map((plate) => [plate.size, plate.r, plate.cx, plate.shaftStart, plate.shaftEnd])
    );
  });

  it("gives a round button the box of its plate, as shares of the wheel", () => {
    expect(plateBox("plate", 598, 250, 80)).toEqual({ "--plate-x": "103.60%", "--plate-y": "34.00%", "--plate-d": "32.00%" });
  });
});
