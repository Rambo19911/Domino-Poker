// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { soundEffects } from "../../lib/audio/soundEffects";
import { getAppStrings } from "../../lib/i18n";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { stubPen, wantMotion } from "../slam/table";
import { letMove, moveNothing } from "../teams/moving";

/** Crystal Eye in the store: a small table that is not real, with one tile to open. */

const pictures = vi.hoisted(() => ({ asked: [] as string[], comes: Promise.resolve() }));
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: async (src: string) => (pictures.asked.push(src), await pictures.comes, new Image())
}));

const store = { status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: true }, buying: null, load: async () => undefined, buy: async () => "bought", buySet: async () => "bought", wear: async () => true } as unknown as UsePlayerStore;
const audio = { play: vi.fn(), effectsOn: true, turnEffectsOn: vi.fn() } as unknown as AudioSettings;
const close = vi.fn();
const plays = vi.fn();
const wait = (ms = 0) => act(async () => (await vi.dynamicImportSettled(), void (await vi.advanceTimersByTimeAsync(ms))));
const preview = () => document.querySelector<HTMLElement>(".shopPreview")!;
const byName = (name: string | RegExp) => screen.queryAllByRole("button", { name, hidden: true });
const press = (button: HTMLElement) => fireEvent.click(button);
const jewel = () => byName("Open a tile")[0]!;
const canPress = () => jewel().getAttribute("aria-disabled") === "false";
const backs = () => byName(/^Open tile \d of AI \d$/u);
const open = () => preview().querySelectorAll(".eyedTile .eyedFace");
const lying = () => [...preview().querySelectorAll<HTMLElement>(".hiddenTile")].filter((tile) => tile.closest(".eyedTile") === null);

async function showEye() {
  const view = render(<StoreDialog audio={audio} labels={getAppStrings("en")} locale="en" initialTab="table" store={store} user={null} balance={null} isAuthed={false} onClose={close} onRequireLogin={vi.fn()} onEarnCoins={vi.fn()} onOpenArena={vi.fn()} />);
  press(screen.getByRole("tab", { name: "Crystal Eye" }));
  // A phone shows nothing of it until it is picked.
  press(screen.getByRole("button", { name: /^Crystal Eye/u }));
  await wait();
  return view;
}
/** The width of a phone, where motion is wanted. */
const onPhone = () => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 480px)", addEventListener: vi.fn(), removeEventListener: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  pictures.asked = [];
  wantMotion(true);
  stubPen();
  letMove();
  vi.spyOn(soundEffects, "play").mockImplementation(plays);
  vi.spyOn(soundEffects, "loadSound").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  moveNothing();
  tableEffects.set(true);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Crystal Eye in the store", () => {
  // First: what has come once stays for the page.
  it("waits for its pictures", async () => {
    let come = (): void => undefined;
    pictures.comes = new Promise((resolve) => void (come = resolve));
    await showEye();
    await wait(5_000);
    expect(canPress()).toBe(false);
    come();
    await wait();
    expect(canPress()).toBe(true);
  });

  it("is a table with the player at it and three hands: whoever looks opens one tile, hears it, and begins anew with a click", async () => {
    await showEye();
    await wait(5_000);
    expect([lying().length, preview().querySelectorAll(".playerProfileWrap").length, canPress(), backs()]).toEqual([9, 1, true, []]);
    press(jewel());
    expect(backs().map((back) => back.getAttribute("aria-label"))).toEqual([1, 2, 3].flatMap((seat) => [1, 2, 3].map((nth) => `Open tile ${nth} of AI ${seat}`)));
    press(backs()[4]!);
    press(jewel());
    await wait(1_000);
    expect([open().length, lying().length, canPress(), backs(), plays.mock.calls]).toEqual([1, 8, false, [], [["crystalEye"]]]);
    expect(screen.getByRole("img", { name: /^AI 2 has \d-\d/u })).toBeTruthy();

    press(byName("Play again")[0]!);
    await wait();
    expect([open().length, lying().length, canPress()]).toEqual([0, 9, true]);
  });

  it("each back lies where it answers", async () => {
    await showEye();
    press(jewel());
    const at = (tile: HTMLElement, by = [0, 0]) => [Number.parseFloat(tile.style.left) + by[0]!, Number.parseFloat(tile.style.top) + by[1]!].join();
    const laid = lying().map((tile) => at(tile, [Number.parseFloat(tile.parentElement!.style.left), Number.parseFloat(tile.parentElement!.style.top)]));
    expect(backs().map((back) => at(back)).sort()).toEqual(laid.sort());
  });

  it("a press on anything else in the window does what it always does, and the first Escape only puts the Eye away", async () => {
    await showEye();
    press(jewel());
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect([backs(), close.mock.calls]).toEqual([[], []]);
    press(jewel());
    press(screen.getByRole("tab", { name: "Slams" }));
    expect(preview().dataset.kind).toBe("slam_fx");
  });

  it("on a phone, where the tiles are too small for a finger, it is played by itself, and cannot be pressed", async () => {
    onPhone();
    await showEye();
    expect([preview().querySelector(".slamStage")!.hasAttribute("inert"), open().length]).toEqual([true, 0]);
    await wait(4_000);
    expect([open().length, plays.mock.calls]).toEqual([1, [["crystalEye"]]]);
    press(byName("Play again")[0]!);
    await wait();
    expect(open()).toHaveLength(0);
    await wait(4_000);
    expect(open()).toHaveLength(1);
  });

  it("leaves nothing running with the window", async () => {
    for (const where of [() => undefined, onPhone]) {
      where();
      const view = await showEye();
      await wait(500);
      view.unmount();
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it.each([
    ["the effects are turned off", () => tableEffects.set(false)],
    ["less motion is asked for", () => wantMotion(false)]
  ])("is a still picture that says why where %s, and nothing more is loaded", async (_why, turn) => {
    turn();
    await showEye();
    expect(preview().querySelector(".shopPreviewArt")?.getAttribute("src")).toBe("/assets/teams/bonus/B10-crystal-eye.avif");
    expect([screen.queryByText("Table effects are off") !== null, byName("Play again"), pictures.asked.filter((src) => src.includes("/eye/"))]).toEqual([true, [], []]);
  });
});
