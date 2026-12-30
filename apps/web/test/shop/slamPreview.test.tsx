// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { STORE_CATALOG } from "@domino-poker/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SlamPreview } from "../../components/shop/SlamPreview";
import { StoreDialog } from "../../components/StoreDialog";
import { soundEffects } from "../../lib/audio/soundEffects";
import { getAppStrings } from "../../lib/i18n";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { holdClock, stubPen, wantMotion } from "../slam/table";

/** The pictures that an effect is drawn with come when the test says so. */
const pictures = vi.hoisted(() => ({ come: (): void => undefined }));
vi.mock("../../lib/slam/picture", () => ({ loadPicture: () => new Promise((resolve) => (pictures.come = () => resolve(new Image()))) }));

/** The slams in the store, played by the tables' own effects on a small table. */

const store: UsePlayerStore = { status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: true }, buying: null, load: async () => undefined, buy: async () => "bought", buySet: async () => "bought", wear: async () => true, wearAll: async () => true };
const audio = { play: vi.fn(), effectsOn: true, turnEffectsOn: vi.fn() } as unknown as AudioSettings;
const labels = getAppStrings("en");
const open = () =>
  render(
    <StoreDialog audio={audio} labels={labels} locale="en" initialTab="table" store={store} user={null} balance={null} isAuthed={false} onClose={vi.fn()} onRequireLogin={vi.fn()} onEarnCoins={vi.fn()} onOpenArena={vi.fn()} />
  );
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const click = (element: HTMLElement) => act(() => void fireEvent.click(element));
const grid = () => document.querySelector<HTMLElement>('.shopGrid[data-kind="slam_fx"]')!;
const pick = (name: string) => click(within(grid()).getByRole("button", { name: new RegExp(`^${name}`) }));
const drawing = () => document.querySelector<HTMLCanvasElement>(".shopPreview .slamCanvas")?.dataset.on !== undefined;
/** The tile that is slammed is up in the air. */
const flying = () => Number(document.querySelectorAll<HTMLElement>(".slamStageTile .dominoTile")[2]!.style.getPropertyValue("scale") || 1) > 1.1;
const still = () => document.querySelector(".shopPreview .shopPreviewArt")?.getAttribute("src");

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

const showSlams = () => {
  const view = open();
  click(screen.getByRole("tab", { name: "Slams" }));
  return view;
};

describe("the slams in the store", () => {
  it("are six, cheapest first, after the plain knock, and then that of a team's crystal, each a picture", () => {
    showSlams();
    const cards = within(grid()).getAllByRole("button");
    expect(cards.map((card) => card.querySelector("img")?.getAttribute("src"))).toEqual([
      undefined,
      ...["emerald-wave", "gold-sparks", "frost", "phoenix", "nebula", "lightning"].map((name) => `/assets/shop/slam/${name}.webp`),
      "/assets/shop/slam/crystal.webp"
    ]);
  });

  it("show what Lightning does: a tile face down is turned up by the strike, and lies face down again for the next one", () => {
    const face = () => document.querySelector(".slamStage .revealedTile:not([data-turn])");
    const isBack = () => document.querySelector(".slamStage > .hiddenTile") !== null;
    showSlams();
    pick("Lightning");
    expect(screen.getByText("Once per game one of your tiles is charged. Play it and it reveals a random opponent tile to the whole table.")).toBeTruthy();
    wait(300);
    expect([flying(), isBack(), face()]).toEqual([true, true, null]);
    // It strikes, and the arc has still to come.
    wait(400);
    expect([drawing(), isBack(), face()]).toEqual([true, false, null]);
    wait(1500);
    expect(face()).not.toBeNull();
    wait(6000);
    expect([drawing(), vi.getTimerCount(), face() !== null]).toEqual([false, 0, true]);
    click(screen.getByRole("button", { name: "Play again" }));
    expect([isBack(), face()]).toEqual([true, null]);
    wait(300);
    expect([flying(), isBack(), face()]).toEqual([true, true, null]);
    // From the start, in the middle of the flight before.
    click(screen.getByRole("button", { name: "Play again" }));
    wait(300);
    expect([flying(), isBack(), face()]).toEqual([true, true, null]);
    wait(2000);
    expect(face()).not.toBeNull();
  });

  it("do not show the tile before it is struck, not even in the first picture", () => {
    const first = renderToStaticMarkup(<SlamPreview item={STORE_CATALOG.find((item) => item.id === "slam.lightning")!} again={0} />);
    expect([first.includes("hiddenTile"), first.includes("revealedTile")]).toEqual([true, false]);
  });

  it("turn up no tile but with Lightning", () => {
    showSlams();
    pick("Phoenix Flame");
    wait(3000);
    expect(document.querySelectorAll(".slamStage :is(.revealedTile, .hiddenTile)")).toHaveLength(0);
  });

  it("play once as they are picked, and again at each click, on one canvas", () => {
    showSlams();
    pick("Frost Shatter");
    wait(330);
    expect(flying()).toBe(true);
    wait(370);
    expect([flying(), drawing(), document.querySelectorAll("canvas").length]).toEqual([false, true, 1]);
    wait(8000);
    expect([drawing(), vi.getTimerCount()]).toEqual([false, 0]);
    const again = screen.getByRole("button", { name: "Play again" });
    click(again);
    wait(700);
    expect([flying(), drawing()]).toEqual([false, true]);
    // From the start, in the middle of the one before.
    click(again);
    wait(330);
    expect(flying()).toBe(true);
  });

  it("wait for the pictures that Crystal Slam is drawn with, and then show it whole each time", async () => {
    const heard = vi.spyOn(soundEffects, "play").mockReturnValue(undefined);
    showSlams();
    pick("Crystal Slam");
    wait(1000);
    expect([flying(), heard.mock.calls.length]).toEqual([false, 0]);
    pictures.come();
    await act(async () => undefined);
    wait(330);
    expect(flying()).toBe(true);
    wait(3500);
    click(screen.getByRole("button", { name: "Play again" }));
    wait(1000);
    expect(heard.mock.calls.map(([sound]) => sound)).toEqual(["slamBreath", "slamStrike", "slamBreath", "slamStrike"]);
  });

  it("stop as another item is picked, and with the window", () => {
    const view = showSlams();
    pick("Phoenix Flame");
    wait(700);
    const before = document.querySelector("canvas")!;
    pick("Emerald Wave");
    expect([before.isConnected, document.querySelectorAll("canvas").length]).toEqual([false, 1]);
    wait(330);
    expect(flying()).toBe(true);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("are a still picture that says why where the effects are turned off, until they are on", () => {
    tableEffects.set(false);
    showSlams();
    pick("Nebula Portal");
    expect(still()).toBe("/assets/shop/slam/nebula.webp");
    expect(screen.getByText("Table effects are off")).toBeTruthy();
    expect([screen.queryByRole("button", { name: "Play again" }), document.querySelector("canvas"), vi.getTimerCount()]).toEqual([null, null, 0]);
    act(() => tableEffects.set(true));
    expect(still()).toBeUndefined();
    wait(1300);
    expect(drawing()).toBe(true);
  });

  it("are the same still picture for who wants less motion", () => {
    wantMotion(false);
    showSlams();
    pick("Golden Sparks");
    expect(still()).toBe("/assets/shop/slam/gold-sparks.webp");
    expect(screen.getByText("Table effects are off")).toBeTruthy();
  });
});
