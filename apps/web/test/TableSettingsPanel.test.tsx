// @vitest-environment happy-dom
import type { SeasonId } from "@domino-poker/shared";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableSettingsPanel } from "../components/TableSettingsPanel";
import { reactionsShown } from "../lib/reactions/shown";
import { seasonsShown } from "../lib/season/shown";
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

  it("end with the stickers and gifts of the others, a switch of its own and the one of the table's menu, and with the seasons", () => {
    expect(screen.getAllByRole("checkbox").map((each) => each.closest("label")?.textContent)).toEqual(["Show all tiles the same", "Table effects", "Screen shake", "Stickers and gifts", "Seasons"]);
    expect(control("Stickers and gifts").checked).toBe(true);
    press("Table effects");
    expect(control("Stickers and gifts").disabled).toBe(false);
    press("Stickers and gifts");
    expect([reactionsShown.on(), localStorage.getItem("domino-poker-reactions")]).toEqual([false, "off"]);
    act(() => reactionsShown.set(true));
    expect(control("Stickers and gifts").checked).toBe(true);
  });

  it("follow a change made in another tab", () => {
    elsewhere(EFFECTS, "off");
    expect([control("Table effects").checked, tableEffects.on()]).toEqual([false, false]);
    elsewhere(EFFECTS, "on");
    expect(control("Table effects").checked).toBe(true);
  });
});

describe("the switch of the seasons, in the settings", () => {
  const names = () => screen.getAllByRole("checkbox").map((each) => each.closest("label")?.textContent);
  /** Opens the settings anew with these seasons ready. */
  const openWith = (...seasons: SeasonId[]) => {
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    window.__seasons = seasons;
    render(<TableSettingsPanel locale="en" onClick={click} />);
  };
  afterEach(() => {
    delete window.__seasons;
    vi.unstubAllEnvs();
  });

  it("is not there while no season is ready", () => {
    openWith();
    expect(names()).toEqual(["Show all tiles the same", "Table effects", "Screen shake", "Stickers and gifts"]);
  });

  it("comes last once one is, is on, and is a choice of this device", () => {
    openWith("winter");
    expect(names()).toEqual(["Show all tiles the same", "Table effects", "Screen shake", "Stickers and gifts", "Seasons"]);
    expect(control("Seasons").checked).toBe(true);
    press("Seasons");
    expect([control("Seasons").checked, seasonsShown.on(), localStorage.getItem("domino-poker-seasons")]).toEqual([false, false, "off"]);
    expect(click).toHaveBeenCalledTimes(1);
    press("Seasons");
    expect(seasonsShown.on()).toBe(true);
  });

  it("does not hang on the effects of the tables", () => {
    openWith("winter");
    press("Table effects");
    expect([control("Seasons").checked, control("Seasons").disabled]).toEqual([true, false]);
  });
});
