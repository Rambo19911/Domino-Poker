// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings } from "../../lib/i18n";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { holdClock, stubPen, wantMotion } from "../slam/table";

/** The victories in the store, played round the player's own avatar. */

const store: UsePlayerStore = { status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: true }, buying: null, load: async () => undefined, buy: async () => "bought", buySet: async () => "bought", wear: async () => true, wearAll: async () => true };
const audio = { play: vi.fn(), effectsOn: true, turnEffectsOn: vi.fn() } as unknown as AudioSettings;
const open = () =>
  render(
    <StoreDialog audio={audio} labels={getAppStrings("en")} locale="en" initialTab="table" store={store} user={null} balance={null} isAuthed={false} onClose={vi.fn()} onRequireLogin={vi.fn()} onEarnCoins={vi.fn()} onOpenArena={vi.fn()} />
  );
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const click = (element: HTMLElement) => act(() => void fireEvent.click(element));
const grid = () => document.querySelector<HTMLElement>('.shopGrid[data-kind="victory_fx"]')!;
const pick = (name: string) => click(within(grid()).getByRole("button", { name: new RegExp(`^${name}`) }));
const preview = () => document.querySelector<HTMLElement>(".shopPreview")!;
const showVictories = () => {
  const view = open();
  click(screen.getByRole("tab", { name: "Victories" }));
  return view;
};

beforeEach(() => {
  holdClock();
  wantMotion(true);
  stubPen();
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the victories in the store", () => {
  it("are two, cheapest first, after the plain one, each a picture with its price, and then that of a team's crystal with its level", () => {
    showVictories();
    const cards = within(grid()).getAllByRole("button");
    expect(cards.map((card) => card.querySelector("img")?.getAttribute("src"))).toEqual([undefined, "/assets/shop/victory/coin-rain.webp", "/assets/shop/victory/fireworks.webp", "/assets/teams/bonus/B08-crystal-victory.avif"]);
    expect(cards.map(({ textContent }) => textContent?.replace(/\D/g, ""))).toEqual(["", "300000", "500000", "28"]);
  });

  it("play round the player's own avatar once as they are picked, and again at each click", () => {
    showVictories();
    pick("Coin Rain");
    expect(preview().querySelector(".victoryAvatar img")?.getAttribute("src")).toContain("/assets/avatars/");
    expect(within(preview()).getByText("Winner")).toBeTruthy();
    wait(7000);
    expect(vi.getTimerCount()).toBe(0);
    const canvas = preview().querySelector("canvas");
    click(screen.getByRole("button", { name: "Play again" }));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    expect(preview().querySelectorAll("canvas")).toHaveLength(1);
    expect(preview().querySelector("canvas")).not.toBe(canvas);
  });

  it("show the plain one too, which everybody has", () => {
    showVictories();
    pick("Default");
    expect(within(preview()).getByText("Winner")).toBeTruthy();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it("leave nothing running with the window", () => {
    const view = showVictories();
    pick("Emerald Fireworks");
    wait(500);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["the effects are turned off", () => tableEffects.set(false)],
    ["less motion is asked for", () => wantMotion(false)]
  ])("are a still picture that says why where %s", (_why, turn) => {
    turn();
    showVictories();
    pick("Emerald Fireworks");
    expect(preview().querySelector(".shopPreviewArt")?.getAttribute("src")).toBe("/assets/shop/victory/fireworks.webp");
    expect(screen.getByText("Table effects are off")).toBeTruthy();
    expect([document.querySelector("canvas"), screen.queryByRole("button", { name: "Play again" })]).toEqual([null, null]);
    pick("Default");
    expect(preview().querySelector("img")?.getAttribute("src")).toContain("/assets/avatars/");
  });
});
