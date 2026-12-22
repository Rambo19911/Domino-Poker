// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableSettingsPanel } from "../components/TableSettingsPanel";
import { screenShake, tableEffects } from "../lib/tableEffects";

const EFFECTS = "domino-poker-table-effects";
const SHAKE = "domino-poker-screen-shake";
const click = vi.fn();
const control = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const press = (name: string) => act(() => control(name).click());
/** Another tab of the browser changed what is kept. */
const elsewhere = (key: string, value: string) =>
  act(() => {
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

beforeEach(() => {
  localStorage.clear();
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: null })));
  click.mockClear();
  render(<TableSettingsPanel locale="en" onClick={click} />);
});
afterEach(cleanup);

describe("the effects of the tables, in the settings", () => {
  it("are on, and so is the shake, until the player says otherwise", () => {
    expect([control("Table effects").checked, control("Screen shake").checked]).toEqual([true, true]);
    expect([tableEffects.on(), screenShake.on()]).toEqual([true, true]);
    expect(control("Show all tiles the same").checked).toBe(false);
  });

  it("without the shake keep everything else", () => {
    press("Screen shake");
    expect([tableEffects.on(), screenShake.on()]).toEqual([true, false]);
    expect([localStorage.getItem(EFFECTS), localStorage.getItem(SHAKE)]).toEqual([null, "off"]);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("turned off leave nothing to shake, and turned on again bring back what was chosen", () => {
    press("Table effects");
    expect(localStorage.getItem(EFFECTS)).toBe("off");
    expect([control("Screen shake").checked, control("Screen shake").disabled]).toEqual([false, true]);
    press("Table effects");
    expect([control("Screen shake").checked, control("Screen shake").disabled]).toEqual([true, false]);
  });

  it("follow a change made in another tab", () => {
    elsewhere(EFFECTS, "off");
    expect([control("Table effects").checked, tableEffects.on()]).toEqual([false, false]);
    elsewhere(EFFECTS, "on");
    expect(control("Table effects").checked).toBe(true);
  });
});
