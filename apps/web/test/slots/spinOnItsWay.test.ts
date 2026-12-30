// @vitest-environment happy-dom
import type { SpinResult } from "@domino-poker/core/slots";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SpinFailure, SpinRequest, SpinResponse } from "../../components/slots/app/GameController";
import { openGame, REELS_MS, WIN_MS, type SlotsButton } from "./openGame";

const taken = (spinId: string): SpinResponse => ({
  ok: true,
  value: { balance: 1_000_000, payout: 0, result: { spinId, totalWin: 0n } as SpinResult }
});

/** A server that takes every spin and needs `ms` to say so. */
function slowServer(ms: number) {
  const asked: { readonly spinId: string; readonly lineBet: number }[] = [];
  const spin: SpinRequest = async (spinId, lineBet) => {
    asked.push({ spinId, lineBet });
    await new Promise((resolve) => setTimeout(resolve, ms));
    return taken(spinId);
  };
  return { asked, spin };
}

/** What must not be chosen while a spin runs. */
const CHOICES: readonly SlotsButton[] = ["Auto spin", "Game rules and paytable", "Decrease bet", "Increase bet", "Maximum bet"];

describe("Domino Slots while a spin waits for the server's answer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it.each([50, 500, 3_000])("begins as many auto spins as are picked, however early Auto is pressed: an answer after %i ms", async (ms) => {
    const { asked, spin } = slowServer(ms);
    const game = openGame(spin);
    game.press("Maximum bet");
    game.press("Spin");
    // Somebody who cannot wait: Auto is pressed until its window opens, and a number picked a second later.
    while (!game.isAutoWindowOpen()) {
      await vi.advanceTimersByTimeAsync(20);
      game.press("Auto spin");
    }
    await vi.advanceTimersByTimeAsync(1_000);
    game.pick(10);
    await vi.advanceTimersByTimeAsync(20 * (ms + REELS_MS + WIN_MS));

    expect(asked).toHaveLength(1 + 10);
    expect(new Set(asked.map(({ spinId }) => spinId)).size, "every spin is one of its own").toBe(1 + 10);
    expect(new Set(asked.map(({ lineBet }) => lineBet)), "at the bet on the screen").toEqual(new Set([200]));
    expect(game.store.getState()).toMatchObject({ phase: "IDLE", autoSpin: null });
  });

  it("lets nothing be chosen from the press until the spin is over, and takes one bet however often Spin is pressed", async () => {
    const { asked, spin } = slowServer(500);
    const game = openGame(spin);
    game.press("Increase bet");
    game.press("Spin");
    for (let ms = 0; ms < 500 + REELS_MS + WIN_MS; ms += 100) {
      expect(CHOICES.filter(game.isOn), `${ms} ms after the press`).toEqual([]);
      game.button("Maximum bet")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
      expect(game.store.getState().lineBet, `${ms} ms after the press`).toBe(40);
      game.press("Spin");
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(CHOICES.filter(game.isOn)).toEqual(CHOICES);
    expect(asked).toHaveLength(1);
  });

  it.each<SpinFailure["reason"]>(["insufficient", "unauthorized", "rate_limited", "network", "failed"])("gives everything back when it is refused: %s", async (reason) => {
    const game = openGame();
    game.press("Increase bet");
    game.press("Spin");
    await vi.advanceTimersByTimeAsync(500);
    // A button that is switched off loses the keyboard's focus: Enter would then ask for the refused spin no more.
    expect(game.isOn("Spin"), "before the answer").toBe(true);
    expect(CHOICES.filter(game.isOn), "before the answer").toEqual([]);

    await game.answer({ ok: false, reason });
    expect(game.isOn("Spin")).toBe(true);
    expect(CHOICES.filter(game.isOn)).toEqual(CHOICES);
  });

  it("gives everything back when the answer cannot be read", async () => {
    const told = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const game = openGame(() => Promise.reject(new Error("no JSON")));
    game.press("Increase bet");
    game.press("Spin");
    await vi.advanceTimersByTimeAsync(0);
    expect(CHOICES.filter(game.isOn)).toEqual(CHOICES);
    expect(told).toHaveBeenCalledOnce();
    told.mockRestore();
  });

  it("can hold the auto spins: the one that is on its way is the last", async () => {
    const { asked, spin } = slowServer(500);
    const game = openGame(spin);
    game.press("Auto spin");
    game.pick(10);
    await vi.advanceTimersByTimeAsync(150 + 500 + REELS_MS + WIN_MS + 200);
    expect(asked).toHaveLength(2);
    expect(game.isOn("Game rules and paytable"), "Rules between two auto spins").toBe(false);
    game.press("Stop auto spin");
    await vi.advanceTimersByTimeAsync(60_000);

    expect(asked).toHaveLength(2);
    expect(game.store.getState()).toMatchObject({ phase: "IDLE", autoSpin: null });
  });
});
