// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GameController, createInitialState, type SpinFailure, type SpinResponse } from "../../components/slots/app/GameController";
import { GameStore } from "../../components/slots/app/GameStore";
import { AccessibilityBridge } from "../../components/slots/ui/AccessibilityBridge";

/** The game with its buttons and its message, without the drawing. Each spin waits for `answer`. */
function openGame() {
  const host = document.createElement("div");
  document.body.append(host);
  const store = new GameStore(createInitialState());
  const waiting: ((response: SpinResponse) => void)[] = [];
  let ids = 0;
  const controller = new GameController({
    store,
    createSpinId: () => `spin-${++ids}`,
    spin: () => new Promise((resolve) => waiting.push(resolve))
  });
  const nothing = (): void => undefined;
  const bridge = new AccessibilityBridge(host, {
    onRules: nothing,
    onBetMinus: nothing,
    onBetPlus: nothing,
    onMaxBet: nothing,
    onSpin: () => void controller.requestSpin(),
    onAuto: nothing
  });
  store.subscribe((state) => bridge.update(state));
  controller.boot(1_000_000);

  const slot = host.querySelector(".toast-slot")!;
  // A screen reader reads what is put into the region, also when it is the words that stood there.
  const heard: string[] = [];
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes) for (const node of addedNodes) heard.push(node.textContent ?? "");
  }).observe(slot, { childList: true });
  return {
    controller,
    store,
    heard,
    /** The message that is seen now. */
    message: () => (slot.classList.contains("toast-visible") ? slot.textContent : null),
    press: () => host.querySelector<HTMLButtonElement>('button[aria-label="Spin"]')!.click(),
    /** Answers the spin that is on its way; a lost connection is asked a second time by the game itself. */
    answer: async (response: SpinResponse) => {
      do {
        waiting.shift()!(response);
        await vi.advanceTimersByTimeAsync(0);
      } while (waiting.length > 0);
    }
  };
}

const LOST = "CONNECTION PROBLEM — SPIN NOT PLACED";
const refusedFor = (reason: SpinFailure["reason"]): SpinResponse => ({ ok: false, reason });

describe("a refused spin of Domino Slots", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it.each([
    ["network", LOST],
    ["unauthorized", "SESSION EXPIRED — PLEASE LOG IN AGAIN"],
    ["rate_limited", "TOO MANY SPINS — PLEASE WAIT"]
  ] as const)("is told at every press, also for the same reason as before: %s", async (reason, words) => {
    const game = openGame();
    for (const press of [1, 2, 3]) {
      game.press();
      await vi.advanceTimersByTimeAsync(500);
      expect(game.message(), `press ${press}, before the server has answered`).toBeNull();
      await game.answer(refusedFor(reason));
      expect(game.message(), `press ${press}`).toBe(words);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(game.message(), `press ${press}, three seconds later`).toBeNull();
    }
  });

  it("is told again while the message of the one before still stands, and stands three seconds from then", async () => {
    const game = openGame();
    game.press();
    await game.answer(refusedFor("network"));
    await vi.advanceTimersByTimeAsync(1_000);
    game.press();
    await game.answer(refusedFor("network"));
    await vi.advanceTimersByTimeAsync(2_900);

    expect(game.heard).toEqual([LOST, LOST]);
    expect(game.message()).toBe(LOST);
    await vi.advanceTimersByTimeAsync(100);
    expect(game.message()).toBeNull();
  });

  it("no longer counts as short of coins while the next one waits for its answer", async () => {
    const game = openGame();
    game.press();
    await game.answer(refusedFor("insufficient"));
    expect(game.store.getState().error).toBe("NOT_ENOUGH_COINS");

    // `GameApp` tells "NOT ENOUGH COINS" by this after every press, also after one that comes too early.
    game.press();
    expect(game.store.getState().error).toBeNull();
    await game.answer(refusedFor("insufficient"));
    expect(game.store.getState().error).toBe("NOT_ENOUGH_COINS");
  });

  it("ends the auto spins and is told once", async () => {
    const game = openGame();
    game.press();
    await game.answer(refusedFor("network"));

    game.controller.openAutoSpinConfig();
    void game.controller.selectAutoSpin(10);
    await game.answer(refusedFor("network"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(game.heard).toEqual([LOST, "AUTO SPIN STOPPED", LOST]);
    expect(game.store.getState().autoSpin).toBeNull();
  });
});
