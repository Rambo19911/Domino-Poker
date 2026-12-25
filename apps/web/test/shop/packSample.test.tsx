// @vitest-environment happy-dom
import { STORE_CATALOG } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings } from "../../lib/i18n";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { useAudioSettings } from "../../lib/useAudioSettings";
import { browserAudio } from "../audio/browserAudio";
import { PUBLIC_KEY } from "../publicKey";

/** The sound packs in the store, heard through the page's own sounds: only the browser's audio and its files are played by the test. */

// The page's sounds look for the browser's audio as they are loaded.
const page = vi.hoisted(() => {
  const opened: { context?: AudioContext } = {};
  globalThis.AudioContext = function () {
    return opened.context;
  } as unknown as typeof AudioContext;
  return opened;
});
const { context, started, stopped } = browserAudio();
page.context = context;

const asked: string[] = [];
const wear = vi.fn(async () => true);
const close = vi.fn();

function Store() {
  const audio = useAudioSettings("sound.wood");
  const store: UsePlayerStore = {
    status: "ready",
    owned: ["sound.wood", "sound.crystal"],
    worn: { loadout: { sound: "sound.wood" }, public: {}, saved: true },
    buying: null,
    load: async () => undefined,
    buy: async () => "bought",
    buySet: async () => "bought",
    wear,
    wearAll: async () => true
  };
  return (
    <StoreDialog
      audio={audio}
      labels={getAppStrings("en")}
      locale="en"
      initialTab="table"
      store={store}
      user={{ id: "u1", publicKey: PUBLIC_KEY, username: "cup_p2", avatar: "avatar-03" }}
      balance={1_000_000}
      isAuthed
      onClose={close}
      onRequireLogin={vi.fn()}
      onEarnCoins={vi.fn()} onOpenArena={vi.fn()}
    />
  );
}

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const click = async (element: HTMLElement): Promise<void> => {
  act(() => void fireEvent.click(element));
  await wait(0);
};
const panel = (): HTMLElement => screen.getByRole("complementary");
const button = (name: string): HTMLElement => within(panel()).getByRole("button", { name });
const pick = (name: string): Promise<void> =>
  click([...document.querySelectorAll<HTMLElement>(".shopCard")].find((card) => card.querySelector(".shopCardName")?.textContent === name)!);
/** What was heard of the packs since the last look: `marble/tile_placed-1`. The clicks of the buttons are left out. */
const heard = (): string[] =>
  started
    .splice(0)
    .filter((path) => !path.includes("click"))
    .map((path) => path.replace("/assets/shop/sound/", "").replace("/assets/sounds/", "").replace(".mp3", ""));
const wholeOf = (pack: string): string[] => ["domino_deal", "tile_placed-1", "tile_placed-2", "trick_complete"].map((file) => `${pack}/${file}`);
const packFiles = (): string[] => asked.filter((path) => path.startsWith("/assets/shop/sound/"));

async function sounds(): Promise<void> {
  render(<Store />);
  await click(screen.getByRole("tab", { name: "Sounds" }));
  heard();
}

beforeEach(() => {
  localStorage.clear();
  started.length = 0;
  stopped.length = 0;
  asked.length = 0;
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("fetch", vi.fn(async (path: string) => {
    asked.push(path);
    return { ok: true, arrayBuffer: async () => path };
  }));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the sound packs in the store", () => {
  it("are four, cheapest first, after the standard sounds, each a picture and not its name alone", async () => {
    await sounds();
    const cards = [...document.querySelectorAll<HTMLElement>(".shopCard")];
    expect(cards.map((card) => card.textContent)).toEqual(["DefaultYours", "Oak TableEquipped", "Marble Hall150,000", "Casino Chips250,000", "Crystal ChimeOwned"]);
    expect(cards.map((card) => card.querySelector(".dominoTile")?.getAttribute("data-mat"))).toEqual([null, "walnut", "marble", undefined, "crystal"]);
    expect(cards[3]!.querySelector(".shopCardArt img")?.getAttribute("src")).toBe("/assets/shop/sound/chips-art.webp");
    expect(document.querySelectorAll(".shopCardArt .shopSoundMark")).toHaveLength(5);
    expect(document.querySelectorAll(".shopCardWord")).toHaveLength(0);
  });

  it.each([["Oak Table", "wood"], ["Marble Hall", "marble"], ["Casino Chips", "chips"], ["Crystal Chime", "crystal"]])("%s: its sample is of its own sounds, and puts nothing on", async (name, folder) => {
    await sounds();
    await pick(name);
    await click(button("Play sample"));
    await wait(3_000);
    expect(heard()).toEqual(wholeOf(folder));
    expect(wear).not.toHaveBeenCalled();
  });

  it("has a sample of the standard sounds too", async () => {
    await sounds();
    await pick("Default");
    expect(panel().textContent).toContain("Only you hear it.");
    await click(button("Play sample"));
    await wait(3_000);
    expect(heard()).toEqual(["default/domino_deal", "tile_placed", "tile_placed", "trick_complete"]);
  });

  it("loads the pack looked at, and no other", async () => {
    render(<Store />);
    await wait(0);
    expect(packFiles()).toEqual([]);
    await click(screen.getByRole("tab", { name: "Sounds" }));
    await pick("Marble Hall");
    expect(packFiles().filter((path) => /chips|crystal/u.test(path))).toEqual([]);
  });

  it("begins the sample anew at another click, not over the one before", async () => {
    await sounds();
    await pick("Marble Hall");
    await click(button("Play sample"));
    await wait(500);
    await click(button("Play sample"));
    expect(stopped).toEqual(["/assets/shop/sound/marble/domino_deal.mp3"]);
    await wait(3_000);
    expect(heard()).toEqual(["marble/domino_deal", ...wholeOf("marble")]);
  });

  it.each([
    ["another item", () => pick("Crystal Chime")],
    ["another section", () => click(screen.getByRole("tab", { name: "Themes" }))],
    ["another tab", () => click(screen.getByRole("tab", { name: "Tiles" }))],
    ["closing the store", async () => cleanup()],
    ["leaving the page", async () => {
      vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
    }]
  ])("ends the sample with %s", async (_, leave) => {
    await sounds();
    await pick("Marble Hall");
    await click(button("Play sample"));
    await wait(500);
    await leave();
    await wait(3_000);
    expect(heard()).toEqual(["marble/domino_deal"]);
    expect(stopped).toEqual(["/assets/shop/sound/marble/domino_deal.mp3"]);
  });

  it.each([
    ["muted", { "domino-poker-muted": "true", "domino-poker-effects-volume": "0.4" }, "0.4"],
    ["turned down to nothing", { "domino-poker-effects-volume": "0" }, "0.7"],
    ["both", { "domino-poker-muted": "true", "domino-poker-effects-volume": "0" }, "0.7"]
  ])("says that the sound is off when it is %s, loads nothing, and turns it on with the sample", async (_, kept, volume) => {
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
    await sounds();
    await pick("Marble Hall");
    expect(panel().textContent).toContain("Sound is off");
    expect(within(panel()).queryByRole("button", { name: "Play sample" })).toBeNull();
    await wait(3_000);
    expect(heard()).toEqual([]);
    expect(packFiles()).toEqual([]);

    const turnOn = button("Turn on");
    turnOn.focus();
    await click(turnOn);
    expect(panel().textContent).not.toContain("Sound is off");
    expect(document.activeElement).toBe(button("Play sample"));
    await wait(3_000);
    expect(heard()).toEqual(wholeOf("marble"));
    expect(localStorage.getItem("domino-poker-muted")).not.toBe("true");
    expect(localStorage.getItem("domino-poker-effects-volume")).toBe(volume);
  });

  it("gives no sample to what is not a sound", async () => {
    render(<Store />);
    await wait(0);
    expect(within(panel()).queryByRole("button", { name: "Play sample" })).toBeNull();
    expect(STORE_CATALOG.filter((item) => item.kind === "sound_pack")).toHaveLength(4);
  });
});
