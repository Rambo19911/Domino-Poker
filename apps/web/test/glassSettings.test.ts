// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_GLASS_SETTINGS,
  GLASS_CSS_KEY,
  GLASS_DIM,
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
  startGlassSettings,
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

  it("is off until the player turns it on, and then the thick preset at auto quality", () => {
    expect(readGlassSettings()).toEqual(DEFAULT_GLASS_SETTINGS);
    expect(DEFAULT_GLASS_SETTINGS).toMatchObject({ enabled: false, preset: "thick", quality: "auto" });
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
    expect(s.enabled).toBe(DEFAULT_GLASS_SETTINGS.enabled);
  });

  it("migrates the old Dark glass toggle into a dark tint", () => {
    localStorage.setItem(LEGACY_DARK_GLASS_KEY, "on");
    localStorage.setItem(LEGACY_GLASS_KEY, "on");
    expect(readGlassSettings().tint).toBeCloseTo(0.66);
  });

  describe("who had chosen glass before it was off by default keeps it", () => {
    it.each([[LEGACY_DARK_GLASS_KEY, "custom"], [LEGACY_GLASS_KEY, "thick"]] as const)("by the old switch %s", (key, preset) => {
      localStorage.setItem(key, "on");
      expect(readGlassSettings()).toMatchObject({ enabled: true, preset });
      localStorage.setItem(key, "off");
      expect(readGlassSettings()).toEqual(DEFAULT_GLASS_SETTINGS);
    });

    it.each([true, false])("by the saved settings: on is %s", (enabled) => {
      localStorage.setItem(GLASS_SETTINGS_KEY, JSON.stringify({ ...DEFAULT_GLASS_SETTINGS, enabled }));
      expect(readGlassSettings().enabled).toBe(enabled);
    });

    it("a style saved while it had no tint has the tint it has now; a look of the player's own stays without one", () => {
      const old = { enabled: true, quality: "auto", refraction: 20, depth: 9, dispersion: 0.17, blur: 0, saturation: 1.06, rim: 1, tint: 0, shadow: 0.17 };
      expect(parseGlassSettings(JSON.stringify({ ...old, preset: "lens" }))).toMatchObject({ preset: "lens", ...GLASS_PRESETS.lens });
      expect(parseGlassSettings(JSON.stringify({ ...old, preset: "custom" })).tint).toBe(0);
      for (const { tint } of Object.values(GLASS_PRESETS)) expect(tint).toBeGreaterThan(0);
    });
  });

  it("choosing a preset copies its look; moving a slider makes it custom", () => {
    const lens = withPreset(DEFAULT_GLASS_SETTINGS, "lens");
    expect(lens).toMatchObject({ preset: "lens", ...GLASS_PRESETS.lens });
    const tuned = withValue(lens, "dispersion", 5);
    expect(tuned.preset).toBe("custom");
    expect(tuned.dispersion).toBe(GLASS_RANGES.dispersion.max);
  });

  it("maps settings to html attributes and CSS variables", () => {
    const css = glassCss({ ...DEFAULT_GLASS_SETTINGS, enabled: true, blur: 12, saturation: 1.3, tint: 0.5, quality: "full" });
    expect(css.attrs).toEqual({ glass: "on", glassQuality: "full" });
    expect(css.vars["--glass-blur"]).toBe("12px");
    expect(css.vars["--glass-saturate"]).toBe("1.3");
    expect(css.vars["--glass-tint"]).toBe("50%");
    expect(css.vars).toMatchObject({ "--glass-gain": String(GLASS_DIM.gain), "--glass-light": String(GLASS_DIM.light) });
    expect(glassCss({ ...DEFAULT_GLASS_SETTINGS, enabled: false }).attrs.glass).toBeUndefined();
  });

  it("saving persists the settings and the CSS snapshot, and applies them", () => {
    const s = withValue({ ...DEFAULT_GLASS_SETTINGS, enabled: true }, "blur", 20);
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
    expect(document.documentElement.dataset.glass).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--glass-blur")).toBe(`${GLASS_PRESETS.thick.blur}px`);

    localStorage.setItem(GLASS_CSS_KEY, JSON.stringify(glassCss({ ...DEFAULT_GLASS_SETTINGS, enabled: false, blur: 3 })));
    delete document.documentElement.dataset.glass;
    run();
    expect(document.documentElement.dataset.glass).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--glass-blur")).toBe("3px");
  });

  describe("on the first visit after the update", () => {
    const boot = () => {
      const root = document.documentElement;
      delete root.dataset.glass;
      root.removeAttribute("style");
      new Function(getGlassBootstrapScript())();
      return { glass: root.dataset.glass, ground: root.style.getPropertyValue("--glass-tint") };
    };
    const now = { glass: "on", ground: glassCss({ ...DEFAULT_GLASS_SETTINGS, enabled: true }).vars["--glass-tint"] };
    /** What the game kept of its look before. */
    const oldSnapshot = () => localStorage.setItem("domino-poker-glass-css", JSON.stringify({ attrs: { glass: "on", glassQuality: "auto" }, vars: { "--glass-bg": "rgb(var(--overlay-rgb) / 0)" } }));

    it("the old look is not drawn from the old snapshot", () => {
      oldSnapshot();
      expect(boot().glass).toBeUndefined();
    });

    it.each([[GLASS_SETTINGS_KEY, JSON.stringify({ enabled: true, preset: "thick", tint: 0 })], [LEGACY_GLASS_KEY, "on"], [LEGACY_DARK_GLASS_KEY, "on"]])("glass that was chosen (%s) is there, with its new tint", (key, value) => {
      oldSnapshot();
      localStorage.setItem(key, value);
      expect(boot()).toEqual(now);
    });

    it("glass that was turned off is off, and settings that cannot be read are none", () => {
      localStorage.setItem(LEGACY_GLASS_KEY, "on");
      for (const value of [JSON.stringify({ enabled: false }), "{not json"]) {
        localStorage.setItem(GLASS_SETTINGS_KEY, value);
        expect(boot().glass).toBeUndefined();
      }
    });

    it("from then on the page starts with the player's own look", () => {
      oldSnapshot();
      localStorage.setItem(GLASS_SETTINGS_KEY, JSON.stringify({ ...DEFAULT_GLASS_SETTINGS, enabled: true, preset: "custom", tint: 0.3 }));
      startGlassSettings();
      expect(localStorage.getItem("domino-poker-glass-css")).toBeNull();
      expect(boot()).toEqual({ glass: "on", ground: "30%" });
    });

    it("who never chose has nothing kept, so a later default is theirs too", () => {
      startGlassSettings();
      expect(localStorage.length).toBe(0);
      expect(document.documentElement.dataset.glass).toBeUndefined();
    });
  });
});
