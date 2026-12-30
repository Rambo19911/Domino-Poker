// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings } from "../../lib/i18n";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { wantMotion } from "../slam/table";
import { letMove, moveNothing, moving } from "../teams/moving";

/** Living Frame in the store, round the player's own avatar: it shows what it answers at a table, the player's turn and a trick they win. */

const pictures = vi.hoisted(() => ({ come: true }));
vi.mock("../../lib/slam/picture", () => ({
  loadPicture: async () => {
    if (!pictures.come) throw new Error("not come");
    return new Image();
  }
}));

const store = { status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: true }, buying: null, load: async () => undefined, buy: async () => "bought", buySet: async () => "bought", wear: async () => true } as unknown as UsePlayerStore;
const audio = { play: vi.fn(), effectsOn: true, turnEffectsOn: vi.fn() } as unknown as AudioSettings;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const click = (element: HTMLElement) => act(() => void fireEvent.click(element));
const preview = () => document.querySelector<HTMLElement>(".shopPreview")!;
const playAgain = () => screen.queryByRole("button", { name: "Play again" });
const showFrame = async (name: string) => {
  const view = render(<StoreDialog audio={audio} labels={getAppStrings("en")} locale="en" initialTab="identity" store={store} user={null} balance={null} isAuthed={false} onClose={vi.fn()} onRequireLogin={vi.fn()} onEarnCoins={vi.fn()} onOpenArena={vi.fn()} />);
  click(screen.getByRole("tab", { name: "Frames" }));
  click(screen.getAllByRole("button").find((each) => each.textContent!.startsWith(name))!);
  await wait(0);
  return view;
};

const hasTurn = () => preview().querySelector(".livingFrame.turn") !== null;
const waves = () => moving().filter(({ element, endless }) => !endless && element.matches(".livingCrystal")).length;
/** What is seen of a turn and of a trick, a tenth of a second after the other. */
async function seenFor(ms: number): Promise<string> {
  let seen = "";
  for (let passed = 0; passed < ms; passed += 100) {
    const now = hasTurn() ? "turn" : waves() > 0 ? "trick" : "calm";
    if (!seen.endsWith(now)) seen += ` ${now}`;
    await wait(100);
  }
  return seen.trim();
}

beforeEach(() => {
  vi.useFakeTimers();
  pictures.come = true;
  wantMotion(true);
  letMove();
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  moveNothing();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Living Frame in the store", () => {
  // First: what has come once stays for the page.
  it("is its still picture where its pieces do not come, and waits for no turn", async () => {
    pictures.come = false;
    await showFrame("Living Frame");
    expect([preview().querySelector(".livingFrame"), vi.getTimerCount()]).toEqual([null, 0]);
  });

  it("shows the player's turn and then the wave of a trick they win, and both again at each click", async () => {
    await showFrame("Living Frame");
    expect(await seenFor(8_000)).toBe("calm turn trick");
    expect(vi.getTimerCount()).toBe(0);
    click(playAgain()!);
    expect(await seenFor(8_000)).toBe("trick turn trick");
  });

  it("begins anew when it is asked for in the middle of the turn, with one turn and one trick", async () => {
    await showFrame("Living Frame");
    await wait(2_000);
    expect(hasTurn()).toBe(true);
    click(playAgain()!);
    expect(await seenFor(8_000)).toBe("calm turn trick");
  });

  it("does so with the effects of the tables turned off as well: it lives at a table then, too", async () => {
    tableEffects.set(false);
    await showFrame("Living Frame");
    expect([await seenFor(8_000), playAgain() !== null, screen.queryByText("Table effects are off")]).toEqual(["calm turn trick", true, null]);
  });

  it("is a still picture with nothing to play for who wants less motion", async () => {
    wantMotion(false);
    await showFrame("Living Frame");
    expect([preview().querySelectorAll(".frameImg").length, playAgain(), screen.queryByText("Table effects are off"), vi.getTimerCount()]).toEqual([1, null, null, 0]);
  });

  it("is the only frame that plays something", async () => {
    await showFrame("Domino Sovereign");
    expect([preview().querySelector(".frameImg.turn"), playAgain(), vi.getTimerCount()]).toEqual([null, null, 0]);
    await wait(8_000);
    expect(preview().querySelector(".frameImg.turn")).toBeNull();
  });

  it("leaves nothing running with the window", async () => {
    const view = await showFrame("Living Frame");
    await wait(2_000);
    view.unmount();
    expect([vi.getTimerCount(), moving()]).toEqual([0, []]);
  });
});
