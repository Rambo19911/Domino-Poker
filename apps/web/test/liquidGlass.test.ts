import { describe, expect, it } from "vitest";
import { DEFAULT_GLASS_SETTINGS } from "../lib/glass/settings";
import { filterMarkup, lensWanted } from "../lib/glass/liquidGlass";

describe("when the lens runs", () => {
  const env = { supported: true, lowMotion: false };

  it("runs for enabled glass on a supporting browser", () => {
    expect(lensWanted(DEFAULT_GLASS_SETTINGS, env)).toBe(true);
  });

  it("stays off when glass is off, blur-only, or unsupported", () => {
    expect(lensWanted({ ...DEFAULT_GLASS_SETTINGS, enabled: false }, env)).toBe(false);
    expect(lensWanted({ ...DEFAULT_GLASS_SETTINGS, quality: "basic" }, env)).toBe(false);
    expect(lensWanted(DEFAULT_GLASS_SETTINGS, { ...env, supported: false })).toBe(false);
  });

  it("auto quality gives way on low-end devices; full quality does not", () => {
    expect(lensWanted(DEFAULT_GLASS_SETTINGS, { ...env, lowMotion: true })).toBe(false);
    expect(lensWanted({ ...DEFAULT_GLASS_SETTINGS, quality: "full" }, { ...env, lowMotion: true })).toBe(true);
  });
});

describe("SVG filter", () => {
  const base = { id: "lg-1", width: 300, height: 200, map: "data:map", scale: 70, blur: 8, saturation: 1.5 };

  it("blurs, refracts and saturates the backdrop in one filter sized to the element", () => {
    const m = filterMarkup({ ...base, dispersion: 0 });
    expect(m).toContain('id="lg-1"');
    expect(m).toContain('width="300" height="200"');
    expect(m).toContain('color-interpolation-filters="sRGB"');
    expect(m).toContain('stdDeviation="4"');
    expect(m.match(/feDisplacementMap/g)).toHaveLength(1);
    expect(m).toContain('scale="70"');
    expect(m).toContain('type="saturate" values="1.5"');
  });

  it("splits red, green and blue with different strengths for dispersion", () => {
    const m = filterMarkup({ ...base, dispersion: 0.2 });
    expect(m.match(/feDisplacementMap/g)).toHaveLength(3);
    expect(m).toContain('scale="77"');
    expect(m).toContain('scale="63"');
    expect(m.match(/mode="screen"/g)).toHaveLength(2);
  });

  it("escapes the map URL so it cannot break out of the attribute", () => {
    expect(filterMarkup({ ...base, dispersion: 0, map: 'x" onload="y' })).not.toContain('" onload="');
  });
});
