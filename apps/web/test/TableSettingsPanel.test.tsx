// @vitest-environment happy-dom
import type { SeasonId } from "@domino-poker/shared";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableSettingsPanel } from "../components/TableSettingsPanel";
import { noticesShown } from "../lib/notices/shown";
import { reactionsShown } from "../lib/reactions/shown";
import { seasonsShown } from "../lib/season/shown";
import { SwitchBoard } from "../lib/switches/SwitchBoard";
import { SwitchesContext } from "../lib/switches/useSwitches";
import { screenShake, tableEffects } from "../lib/tableEffects";

const EFFECTS = "domino-poker-table-effects";
const SHAKE = "domino-poker-screen-shake";
const click = vi.fn();
const control = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const press = (name: string) => act(() => control(name).click());
const names = () => screen.getAllByRole("checkbox").map((each) => each.closest("label")?.textContent);
/** Another tab of the browser changed what is kept. */
const elsewhere = (key: string, value: string) =>
  act(() => {
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

/** With the words that come a moment after the window. */
async function open(switches = new SwitchBoard(async () => [])): Promise<void> {
  render(
    <SwitchesContext.Provider value={switches}>
      <TableSettingsPanel locale="en" onClick={click} />
    </SwitchesContext.Provider>
  );
  await act(async () => void (await import("../lib/teams/newsTexts")));
}

beforeEach(async () => {
  localStorage.clear();
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: null })));
  click.mockClear();
  await open();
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

  it("end with the stickers and gifts of the others, a switch of its own and the one of the table's menu, with the notices and with the seasons", () => {
    expect(names()).toEqual(["Show all tiles the same", "Table effects", "Screen shake", "Stickers and gifts", "Notices about teams and letters", "Seasons"]);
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

describe("the switch of the notices, in the settings", () => {
  it("is on, is a choice of this device, and hangs on no other", () => {
    expect(control("Notices about teams and letters").checked).toBe(true);
    press("Notices about teams and letters");
    expect([control("Notices about teams and letters").checked, noticesShown.on(), localStorage.getItem("domino-poker-notices")]).toEqual([false, false, "off"]);
    expect(click).toHaveBeenCalledTimes(1);
    press("Table effects");
    press("Notices about teams and letters");
    expect([noticesShown.on(), control("Notices about teams and letters").disabled]).toEqual([true, false]);
  });

  it.each([
    { off: ["teams"], isThere: true },
    { off: ["letters"], isThere: true },
    { off: ["teams", "letters"], isThere: false }
  ] as const)("is there while a part that tells by notices is on ($off switched off for everybody)", async ({ off, isThere }) => {
    cleanup();
    const board = new SwitchBoard(async () => [...off]);
    await board.ask();
    await open(board);
    expect(names()).toEqual(["Show all tiles the same", "Table effects", "Screen shake", "Stickers and gifts", ...(isThere ? ["Notices about teams and letters"] : []), "Seasons"]);
  });
});

describe("the switch of the seasons, in the settings", () => {
  /** Opens the settings anew with these seasons ready. */
  const openWith = (...seasons: SeasonId[]): Promise<void> => {
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    window.__seasons = seasons;
    return open();
  };
  afterEach(() => {
    delete window.__seasons;
    vi.unstubAllEnvs();
  });

  it("is not there while no season is ready", async () => {
    await openWith();
    expect(names()).toEqual(["Show all tiles the same", "Table effects", "Screen shake", "Stickers and gifts", "Notices about teams and letters"]);
  });

  it("comes last once one is, is on, and is a choice of this device", async () => {
    await openWith("winter");
    expect(names()).toEqual(["Show all tiles the same", "Table effects", "Screen shake", "Stickers and gifts", "Notices about teams and letters", "Seasons"]);
    expect(control("Seasons").checked).toBe(true);
    press("Seasons");
    expect([control("Seasons").checked, seasonsShown.on(), localStorage.getItem("domino-poker-seasons")]).toEqual([false, false, "off"]);
    expect(click).toHaveBeenCalledTimes(1);
    press("Seasons");
    expect(seasonsShown.on()).toBe(true);
  });

  it("does not hang on the effects of the tables", async () => {
    await openWith("winter");
    press("Table effects");
    expect([control("Seasons").checked, control("Seasons").disabled]).toEqual([true, false]);
  });
});
