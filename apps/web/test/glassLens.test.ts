import { describe, expect, it } from "vitest";
import { bakeDisplacement, bakeRim, lensShift, roundedRectField } from "../lib/glass/lens";

const shape = { width: 200, height: 120, radius: 16 };
const optics = { refraction: 30, depth: 20 };

function px(map: { width: number; data: Uint8ClampedArray }, x: number, y: number) {
  const i = (y * map.width + x) * 4;
  return [map.data[i] ?? 0, map.data[i + 1] ?? 0, map.data[i + 2] ?? 0, map.data[i + 3] ?? 0] as const;
}

describe("rounded rect field", () => {
  it("is negative inside, zero on the outline, with outward normals", () => {
    expect(roundedRectField(100, 60, shape).d).toBeCloseTo(-60);
    const left = roundedRectField(0, 60, shape);
    expect(left.d).toBeCloseTo(0);
    expect([left.nx, left.ny]).toEqual([-1, 0]);
    const corner = roundedRectField(2, 2, shape);
    expect(corner.nx).toBeCloseTo(-Math.SQRT1_2);
    expect(corner.ny).toBeCloseTo(-Math.SQRT1_2);
  });
});

describe("lens profile", () => {
  it("pulls hardest at the rim and is flat past the bevel", () => {
    expect(lensShift(0, 30, 20)).toBeCloseTo(-30);
    expect(lensShift(20, 30, 20)).toBe(0);
    expect(lensShift(40, 30, 20)).toBe(0);
    expect(Math.abs(lensShift(2, 30, 20))).toBeGreaterThan(Math.abs(lensShift(8, 30, 20)));
  });
});

describe("displacement map", () => {
  const map = bakeDisplacement(shape, optics);

  it("matches the element size and leaves the flat middle untouched", () => {
    expect([map.width, map.height]).toEqual([200, 120]);
    expect(px(map, 100, 60).slice(0, 2)).toEqual([128, 128]);
  });

  it("samples from further inside near every edge", () => {
    expect(px(map, 1, 60)[0]).toBeGreaterThan(160);
    expect(px(map, 198, 60)[0]).toBeLessThan(96);
    expect(px(map, 100, 1)[1]).toBeGreaterThan(160);
    expect(px(map, 100, 118)[1]).toBeLessThan(96);
    expect(px(map, 1, 60)[1]).toBe(128);
  });

  it("uses a scale that fits the strongest pull, and none without refraction", () => {
    expect(map.scale).toBeGreaterThanOrEqual(2 * optics.refraction);
    const flat = bakeDisplacement(shape, { refraction: 0, depth: 20 });
    expect(flat.scale).toBe(0);
    expect(px(flat, 1, 60).slice(0, 2)).toEqual([128, 128]);
  });

  it("caps the bevel on thin elements so both sides do not overlap", () => {
    const thin = bakeDisplacement({ width: 200, height: 24, radius: 12 }, { refraction: 30, depth: 40 });
    const [r, g] = px(thin, 100, 12);
    expect(Math.abs(r - 128)).toBeLessThanOrEqual(1);
    expect(Math.abs(g - 128)).toBeLessThanOrEqual(1);
  });
});

describe("rim light", () => {
  it("lights the outline and leaves the middle clear", () => {
    const rim = bakeRim(shape, { rim: 1 }, 1);
    expect(px(rim, 100, 60)[3]).toBe(0);
    expect(px(rim, 100, 0)[3]).toBeGreaterThan(80);
    expect(px(rim, 0, 60)[3]).toBeGreaterThan(80);
  });

  it("bakes at the device pixel ratio and goes dark without rim", () => {
    const hi = bakeRim(shape, { rim: 1 }, 2);
    expect([hi.width, hi.height]).toEqual([400, 240]);
    const none = bakeRim(shape, { rim: 0, innerGlow: 0, innerShadow: 0 }, 1);
    expect(none.data.every((v, i) => i % 4 !== 3 || v === 0)).toBe(true);
  });
});
