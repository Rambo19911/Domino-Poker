import { describe, expect, it } from "vitest";
import { DEFAULT_GLASS_SETTINGS, GLASS_PRESETS } from "../lib/glass/settings";
import { filterMarkup, lensWanted, opticsFor } from "../lib/glass/liquidGlass";

const ON = { ...DEFAULT_GLASS_SETTINGS, enabled: true };

describe("when the lens runs", () => {
  const env = { supported: true, lowMotion: false };

  it("runs for enabled glass on a supporting browser", () => {
    expect(lensWanted(ON, env)).toBe(true);
  });

  it("stays off when glass is off, blur-only, or unsupported", () => {
    expect(lensWanted({ ...ON, enabled: false }, env)).toBe(false);
    expect(lensWanted({ ...ON, quality: "basic" }, env)).toBe(false);
    expect(lensWanted(ON, { ...env, supported: false })).toBe(false);
  });

  it("auto quality gives way on low-end devices; full quality does not", () => {
    expect(lensWanted(ON, { ...env, lowMotion: true })).toBe(false);
    expect(lensWanted({ ...ON, quality: "full" }, { ...env, lowMotion: true })).toBe(true);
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

  it("takes the light of what is behind a window down last, and leaves it to a knob", () => {
    const m = filterMarkup({ ...base, dispersion: 0, dim: { gain: 3, light: 0.25 } });
    const steps = [...m.matchAll(/type="(saturate|linear)"[^>]*?(?:slope="([\d.]+)")?\/>/gu)].map(([, step, slope]) => slope ?? step);
    expect(steps).toEqual(["saturate", "3", "3", "3", "0.25", "0.25", "0.25"]);
    expect(filterMarkup({ ...base, dispersion: 0 })).not.toContain("feComponentTransfer");
  });

  it("splits red, green and blue with different strengths for dispersion", () => {
    const m = filterMarkup({ ...base, dispersion: 0.2 });
    expect(m.match(/feDisplacementMap/g)).toHaveLength(3);
    expect(m).toContain('scale="77"');
    expect(m).toContain('scale="63"');
    expect(m.match(/mode="screen"/g)).toHaveLength(2);
  });

  // Three bends of a whole window took it from 60 pictures a second to 20 (1920x910, Intel Arc 140T, 2026-12-26).
  it.each([["regular", 1], ["clear", 1], ["thick", 1], ["lens", 3]] as const)("the style %s bends what is behind a window %i time(s): only the lens is there for its colours", (style, bends) => {
    expect(filterMarkup({ ...base, ...GLASS_PRESETS[style] }).match(/feDisplacementMap/g)).toHaveLength(bends);
  });

  it("escapes the map URL so it cannot break out of the attribute", () => {
    expect(filterMarkup({ ...base, dispersion: 0, map: 'x" onload="y' })).not.toContain('" onload="');
  });
});

describe("optics per element", () => {
  const mine = { ...DEFAULT_GLASS_SETTINGS, refraction: 70, blur: 30, dispersion: 0.9, rim: 0.2 };

  it("panels follow the user's glass settings", () => {
    expect(opticsFor(undefined, mine)).toMatchObject({ refraction: 70, blur: 30, dispersion: 0.9, rim: 0.2 });
  });

  it("slider and switch knobs are always the clear GlassKit lens", () => {
    expect(opticsFor("knob", mine)).toMatchObject({ refraction: 20, depth: 9, dispersion: 0.17, blur: 0, rim: 1 });
  });
});
