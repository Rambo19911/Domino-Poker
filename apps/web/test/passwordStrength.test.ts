import { describe, expect, it } from "vitest";

import { passwordStrength } from "../lib/auth/passwordStrength";
import { litmusColor, reach } from "../lib/effects/litmus";

describe("how strong a password is", () => {
  it("grows with the kinds and the number of characters", () => {
    expect(passwordStrength("sunnyrain").level).toBe("fair");
    expect(passwordStrength("sunnyRain4").level).toBe("good");
    expect(passwordStrength("sunnyRain#42x").level).toBe("strong");
  });

  it("is weak while the server would refuse it, whatever it is made of", () => {
    expect(passwordStrength("aZ#4kQ!").level).toBe("weak");
    expect(passwordStrength("aZ#4kQ!").meets.length).toBe(false);
  });

  it("counts repeats, runs and well-known beginnings for little", () => {
    expect(passwordStrength("aaaaaaaaaaaa").level).toBe("weak");
    expect(passwordStrength("123456789").level).toBe("weak");
    expect(passwordStrength("Password1").level).toBe("weak");
  });

  it("tells which signs are there, in any alphabet", () => {
    expect(passwordStrength("Žagars7!").meets).toEqual({ length: true, cases: true, digit: true, symbol: true });
    expect(passwordStrength("žagars").meets).toEqual({ length: false, cases: false, digit: false, symbol: false });
  });

  it("is nothing for an empty field", () => {
    expect(passwordStrength("").share).toBe(0);
    expect(reach(0)).toBe(0);
  });
});

describe("the indicator's scale", () => {
  it("goes from red to blue-green, and the first character already leaves a mark", () => {
    const [r, g] = litmusColor(0);
    expect(r).toBeGreaterThan(g);
    const [red, green, blue] = litmusColor(1);
    expect(red).toBeLessThan(green);
    expect(blue).toBe(green);
    expect(reach(0.01)).toBeGreaterThan(0.05);
    expect(reach(1)).toBe(1);
  });
});
