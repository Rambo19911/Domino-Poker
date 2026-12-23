// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlassSettingsPanel } from "../components/GlassSettingsPanel";
import { DEFAULT_GLASS_SETTINGS, GLASS_PRESETS, GLASS_SETTINGS_KEY, readGlassSettings } from "../lib/glass/settings";
import { en } from "../lib/locales/en";

const play = vi.fn();

function renderPanel() {
  return render(<GlassSettingsPanel labels={en} onClick={play} />);
}

describe("GlassSettingsPanel", () => {
  beforeEach(() => {
    localStorage.clear();
    play.mockClear();
  });
  afterEach(cleanup);

  const turnedOn = () => localStorage.setItem(GLASS_SETTINGS_KEY, JSON.stringify({ ...DEFAULT_GLASS_SETTINGS, enabled: true }));

  it("begins with the effect off: the switch comes first and is all that can be pressed", () => {
    const { container } = renderPanel();
    const [first, ...others] = [...container.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input, button")];
    expect(first).toBe(screen.getByRole("checkbox", { name: en.glassEnabledLabel }));
    expect((first as HTMLInputElement).checked).toBe(false);
    expect(others.filter((control) => !control.matches(":disabled") && control.closest("fieldset:disabled") === null)).toEqual([]);
    act(() => first!.click());
    expect(readGlassSettings()).toEqual({ ...DEFAULT_GLASS_SETTINGS, enabled: true });
    expect(document.documentElement.dataset.glass).toBe("on");
    expect(container.querySelector(":disabled")).toBeNull();
  });

  it("the way back to the first look leaves the effect on", () => {
    turnedOn();
    renderPanel();
    fireEvent.change(screen.getByRole("slider", { name: en.glassTintLabel }), { target: { value: "0.2" } });
    act(() => screen.getByRole("button", { name: en.glassResetLabel }).click());
    expect(readGlassSettings()).toEqual({ ...DEFAULT_GLASS_SETTINGS, enabled: true });
  });

  it("shows the current settings: effect on, Thick style, every slider", () => {
    turnedOn();
    renderPanel();
    expect((screen.getByRole("checkbox", { name: en.glassEnabledLabel }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole("button", { name: en.glassPresetThick }).getAttribute("aria-pressed")).toBe("true");
    for (const label of [
      en.glassRefractionLabel, en.glassDepthLabel, en.glassDispersionLabel, en.glassBlurLabel,
      en.glassSaturationLabel, en.glassRimLabel, en.glassTintLabel, en.glassShadowLabel
    ]) {
      expect(screen.getByRole("slider", { name: label })).toBeTruthy();
    }
  });

  it("picking a style saves it and applies it to the page", () => {
    turnedOn();
    renderPanel();
    act(() => screen.getByRole("button", { name: en.glassPresetLens }).click());
    expect(readGlassSettings()).toMatchObject({ preset: "lens", ...GLASS_PRESETS.lens });
    expect(document.documentElement.style.getPropertyValue("--glass-blur")).toBe("0px");
    expect(screen.getByRole("button", { name: en.glassPresetLens }).getAttribute("aria-pressed")).toBe("true");
    expect(play).toHaveBeenCalled();
  });

  it("moving a slider makes the style custom and saves the value", () => {
    turnedOn();
    renderPanel();
    fireEvent.change(screen.getByRole("slider", { name: en.glassRefractionLabel }), { target: { value: "50" } });
    expect(readGlassSettings()).toMatchObject({ preset: "custom", refraction: 50 });
    expect(screen.getByText(en.glassPresetCustom)).toBeTruthy();
  });

  it("turning the effect off and resetting", () => {
    turnedOn();
    renderPanel();
    act(() => screen.getByRole("checkbox", { name: en.glassEnabledLabel }).click());
    expect(readGlassSettings().enabled).toBe(false);
    expect(document.documentElement.dataset.glass).toBeUndefined();
    act(() => screen.getByRole("button", { name: en.glassResetLabel }).click());
    expect(readGlassSettings()).toEqual(DEFAULT_GLASS_SETTINGS);
    expect(localStorage.getItem(GLASS_SETTINGS_KEY)).not.toBeNull();
  });

  it("chooses quality and says when refraction is not available here", () => {
    turnedOn();
    renderPanel();
    act(() => screen.getByRole("button", { name: en.glassQualityBasic }).click());
    expect(readGlassSettings().quality).toBe("basic");
    expect(screen.getByText(en.glassLensUnsupported)).toBeTruthy();
  });
});
