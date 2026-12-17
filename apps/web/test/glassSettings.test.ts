// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_GLASS_SETTINGS,
  GLASS_CSS_KEY,
  GLASS_PRESETS,
  GLASS_RANGES,
  GLASS_SETTINGS_KEY,
  LEGACY_DARK_GLASS_KEY,
  LEGACY_GLASS_KEY,
  getGlassBootstrapScript,
  glassCss,
  parseGlassSettings,
  readGlassSettings,
  saveGlassSettings,
  withPreset,
  withValue
} from "../lib/glass/settings";

describe("glass settings", () => {
  beforeEach(() => {
    localStorage.clear();
    const root = document.documentElement;
    for (const k of Object.keys(root.dataset)) delete root.dataset[k];
    root.removeAttribute("style");
  });

  it("defaults to the thick preset, on, auto quality", () => {
    expect(readGlassSettings()).toEqual(DEFAULT_GLASS_SETTINGS);
    expect(DEFAULT_GLASS_SETTINGS).toMatchObject({ enabled: true, preset: "thick", quality: "auto" });
    expect(DEFAULT_GLASS_SETTINGS.refraction).toBe(GLASS_PRESETS.thick.refraction);
  });

  it("parses stored JSON and clamps every number into its range", () => {
    const s = parseGlassSettings(
      JSON.stringify({ enabled: false, preset: "custom", quality: "basic", refraction: 999, blur: -5, tint: 0.4 })
    );
    expect(s.enabled).toBe(false);
    expect(s.quality).toBe("basic");
    expect(s.preset).toBe("custom");
    expect(s.refraction).toBe(GLASS_RANGES.refraction.max);
    expect(s.blur).toBe(GLASS_RANGES.blur.min);
    expect(s.tint).toBe(0.4);
  });

  it("falls back to defaults for junk, wrong types and unknown enums", () => {
    expect(parseGlassSettings("{not json")).toEqual(DEFAULT_GLASS_SETTINGS);
    const s = parseGlassSettings(JSON.stringify({ preset: "glossy", quality: 3, rim: "bright", enabled: "yes" }));
    expect(s.preset).toBe(DEFAULT_GLASS_SETTINGS.preset);
    expect(s.quality).toBe("auto");
    expect(s.rim).toBe(DEFAULT_GLASS_SETTINGS.rim);
    expect(s.enabled).toBe(true);
  });

  it("migrates the old Dark glass toggle into a dark tint", () => {
    localStorage.setItem(LEGACY_DARK_GLASS_KEY, "on");
    localStorage.setItem(LEGACY_GLASS_KEY, "on");
    expect(readGlassSettings().tint).toBeCloseTo(0.66);
  });

  it("choosing a preset copies its look; moving a slider makes it custom", () => {
    const lens = withPreset(DEFAULT_GLASS_SETTINGS, "lens");
    expect(lens).toMatchObject({ preset: "lens", ...GLASS_PRESETS.lens });
    const tuned = withValue(lens, "dispersion", 5);
    expect(tuned.preset).toBe("custom");
    expect(tuned.dispersion).toBe(GLASS_RANGES.dispersion.max);
  });

  it("maps settings to html attributes and CSS variables", () => {
    const css = glassCss({ ...DEFAULT_GLASS_SETTINGS, blur: 12, saturation: 1.3, tint: 0.5, quality: "full" });
    expect(css.attrs).toEqual({ glass: "on", glassQuality: "full" });
    expect(css.vars["--glass-blur"]).toBe("12px");
    expect(css.vars["--glass-saturate"]).toBe("1.3");
    expect(css.vars["--glass-bg"]).toBe("rgb(var(--overlay-rgb) / 0.5)");
    expect(glassCss({ ...DEFAULT_GLASS_SETTINGS, enabled: false }).attrs.glass).toBeUndefined();
  });

  it("saving persists the settings and the CSS snapshot, and applies them", () => {
    const s = withValue(DEFAULT_GLASS_SETTINGS, "blur", 20);
    saveGlassSettings(s);
    expect(parseGlassSettings(localStorage.getItem(GLASS_SETTINGS_KEY))).toEqual(s);
    expect(JSON.parse(localStorage.getItem(GLASS_CSS_KEY) ?? "{}")).toEqual(glassCss(s));
    const root = document.documentElement;
    expect(root.dataset.glass).toBe("on");
    expect(root.style.getPropertyValue("--glass-blur")).toBe("20px");
    expect(readGlassSettings()).toEqual(s);
  });

  it("the pre-paint bootstrap applies the stored snapshot, or the defaults", () => {
    const run = () => new Function(getGlassBootstrapScript())();
    run();
    expect(document.documentElement.dataset.glass).toBe("on");
    expect(document.documentElement.style.getPropertyValue("--glass-blur")).toBe(`${GLASS_PRESETS.thick.blur}px`);

    localStorage.setItem(GLASS_CSS_KEY, JSON.stringify(glassCss({ ...DEFAULT_GLASS_SETTINGS, enabled: false, blur: 3 })));
    delete document.documentElement.dataset.glass;
    run();
    expect(document.documentElement.dataset.glass).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--glass-blur")).toBe("3px");
  });
});
