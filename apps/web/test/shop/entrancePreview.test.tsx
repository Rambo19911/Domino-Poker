// @vitest-environment happy-dom
import type { StoreItem } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings } from "../../lib/i18n";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { stubPen, wantMotion } from "../slam/table";

/** Grand Entrance in the store: the player comes to a small table through their gate. */

const pictures = vi.hoisted(() => ({ asked: [] as string[], come: true }));
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: async (src: string) => {
    pictures.asked.push(src);
    if (!pictures.come) throw new Error("not come");
    return new Image();
  }
}));

const store = { status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: true }, buying: null, load: async () => undefined, buy: async () => "bought", buySet: async () => "bought", wear: async () => true } as unknown as UsePlayerStore;
const audio = { play: vi.fn(), effectsOn: true, turnEffectsOn: vi.fn() } as unknown as AudioSettings;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const click = (element: HTMLElement) => act(() => void fireEvent.click(element));
const preview = () => document.querySelector<HTMLElement>(".shopPreview")!;
const avatar = () => preview().querySelector<HTMLElement>(".playerProfileWrap")!;
const pick = (name: string) => click(screen.getAllByRole("button").find((each) => each.textContent!.startsWith(name))!);
const showEntrances = (items?: readonly StoreItem[]) => {
  const view = render(<StoreDialog audio={audio} labels={getAppStrings("en")} locale="en" initialTab="table" store={store} user={null} balance={null} isAuthed={false} onClose={vi.fn()} onRequireLogin={vi.fn()} onEarnCoins={vi.fn()} onOpenArena={vi.fn()} {...(items && { items })} />);
  click(screen.getByRole("tab", { name: "Entrances" }));
  return view;
};

beforeEach(() => {
  vi.useFakeTimers();
  [pictures.asked, pictures.come] = [[], true];
  wantMotion(true);
  stubPen();
  Element.prototype.animate = (() => ({ finished: Promise.resolve(), currentTime: 0, cancel: vi.fn() })) as never;
  Element.prototype.getAnimations = () => [];
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Grand Entrance in the store", () => {
  // First: what has come once stays for the page.
  it("leaves the player at the table where its picture does not come", async () => {
    pictures.come = false;
    showEntrances();
    pick("Grand Entrance");
    await wait(0);
    expect([pictures.asked.length > 0, preview().querySelector(".gate"), avatar().dataset.entrance]).toEqual([true, null, undefined]);
  });

  it("brings the player through the gate once, and again at each click", async () => {
    showEntrances();
    pick("Grand Entrance");
    expect(avatar().dataset.entrance).toBe("awaited");
    await wait(0);
    expect([preview().querySelectorAll(".gate").length, avatar().dataset.entrance]).toEqual([1, "comes"]);
    await wait(3_000);
    expect([preview().querySelector(".gate"), avatar().dataset.entrance, vi.getTimerCount()]).toEqual([null, undefined, 0]);
    click(screen.getByRole("button", { name: "Play again" }));
    await wait(0);
    expect(preview().querySelectorAll(".gate")).toHaveLength(1);
  });

  it("leaves nothing running with the window", async () => {
    const view = showEntrances();
    pick("Grand Entrance");
    await wait(500);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is the player at their place for who wears none, and there is nothing to play", () => {
    showEntrances();
    pick("Default");
    expect([preview().querySelector(".gateStage"), preview().childElementCount, screen.queryByRole("button", { name: "Play again" }), screen.queryByText("Table effects are off")]).toEqual([null, 1, null, null]);
  });

  it.each([
    ["the effects are turned off", () => tableEffects.set(false)],
    ["less motion is asked for", () => wantMotion(false)]
  ])("is a still picture that says why where %s, and nothing more is loaded", async (_why, turn) => {
    turn();
    showEntrances();
    pick("Grand Entrance");
    await wait(0);
    expect(preview().querySelector(".shopPreviewArt")?.getAttribute("src")).toBe("/assets/shop/entrance/grand-entrance-open.webp");
    expect([screen.queryByText("Table effects are off") !== null, screen.queryByRole("button", { name: "Play again" }), pictures.asked.filter((src) => src.includes("entrance"))]).toEqual([true, null, []]);
  });
});
