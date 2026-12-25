// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { StoreDialog } from "../../components/StoreDialog";
import { getAppStrings } from "../../lib/i18n";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";
import { tableEffects } from "../../lib/tableEffects";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { wantMotion } from "../slam/table";

/** The packs of stickers in the store: each shows its four, moving as they do at a table. */

const store: UsePlayerStore = { status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: true }, buying: null, load: async () => undefined, buy: async () => "bought", buySet: async () => "bought", wear: async () => true, wearAll: async () => true };
const audio = { play: vi.fn() } as unknown as AudioSettings;
const click = (element: HTMLElement) => act(() => void fireEvent.click(element));
const grid = () => document.querySelector<HTMLElement>('.shopGrid[data-kind="sticker_pack"]')!;
const stickers = (within: ParentNode) => [...within.querySelectorAll("img[data-sticker]")];
const names = (of: ParentNode) => stickers(of).map((each) => each.getAttribute("data-sticker"));
const preview = () => document.querySelector<HTMLElement>('.shopPreview[data-kind="sticker_pack"]')!;

function showStickers() {
  render(<StoreDialog audio={audio} labels={getAppStrings("en")} locale="en" initialTab="table" store={store} user={null} balance={null} isAuthed={false} onClose={vi.fn()} onRequireLogin={vi.fn()} onEarnCoins={vi.fn()} onOpenArena={vi.fn()} />);
  click(screen.getByRole("tab", { name: "Stickers" }));
}

beforeEach(() => wantMotion(true));
afterEach(() => {
  cleanup();
  tableEffects.set(true);
  vi.unstubAllGlobals();
});

it("the packs are four, cheapest first, each with its own four stickers and its price", () => {
  showStickers();
  const cards = within(grid()).getAllByRole("button");
  expect(cards.map((card) => card.querySelector(".shopCardName")?.textContent)).toEqual(["Moods", "Respect", "Attitude", "Big Moments"]);
  expect(cards.map((card) => card.querySelector(".shopCardPrice")?.textContent?.replace(/\D/gu, ""))).toEqual(["40000", "80000", "120000", "200000"]);
  expect(names(cards[1]!)).toEqual(["bravo", "champagne-toast", "heart-eyes", "respect"]);
  expect(new Set(cards.flatMap((card) => names(card))).size).toBe(16);
});

it("the pack picked plays all four, and again when asked, whatever the tables' effects are", () => {
  tableEffects.set(false);
  showStickers();
  click(within(grid()).getByRole("button", { name: /^Attitude/u }));
  expect(names(preview())).toEqual(["sly-bluff", "furious-trump", "cool-boss", "detective"]);
  const [first] = stickers(preview());
  expect(first!.closest(".reactionPlays")).not.toBeNull();
  click(screen.getByRole("button", { name: "Play again" }));
  // Drawn anew, a motion begins from its start.
  expect(first!.isConnected).toBe(false);
  expect(stickers(preview())).toHaveLength(4);
});

it("who asked for less motion sees them still, and is offered no motion", () => {
  wantMotion(false);
  showStickers();
  click(within(grid()).getByRole("button", { name: /^Moods/u }));
  expect(stickers(preview())).toHaveLength(4);
  expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
});
