import { describe, expect, it } from "vitest";

import { Ceilings } from "../../lib/slam/ceilings";

describe("the ceilings of a table's effects", () => {
  it("let three flashes start in any second, and no fourth", () => {
    const ceilings = new Ceilings();
    expect([0, 100, 200, 300, 999].map((now) => ceilings.mayFlash(now))).toEqual([true, true, true, false, false]);
    expect([1000, 1050, 1100, 1150].map((now) => ceilings.mayFlash(now))).toEqual([true, false, true, false]);
  });

  it("let the screen shake strongly once in six seconds, and only lightly in between", () => {
    const ceilings = new Ceilings();
    expect(ceilings.shake("strong", 0)).toBe(1.25);
    expect(ceilings.shake("strong", 1000)).toBe(0.75);
    expect(ceilings.shake("full", 2000)).toBe(0.75);
    expect(ceilings.shake("light", 3000)).toBe(0.75);
    expect(ceilings.shake("none", 3000)).toBe(0);
    expect(ceilings.shake("strong", 5999)).toBe(0.75);
    expect(ceilings.shake("strong", 6000)).toBe(1.25);
  });

  it("leave the rest as the moment asks", () => {
    const ceilings = new Ceilings();
    expect(ceilings.shake("full", 0)).toBe(1);
    expect(ceilings.shake("strong", 100)).toBe(1.25);
  });
});
