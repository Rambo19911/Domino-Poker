import { vi } from "vitest";

import { GameController, createInitialState, type SpinRequest, type SpinResponse } from "../../components/slots/app/GameController";
import { GameStore } from "../../components/slots/app/GameStore";
import { AccessibilityBridge } from "../../components/slots/ui/AccessibilityBridge";
import { AutoSpinDialog } from "../../components/slots/ui/AutoSpinDialog";

export type SlotsButton = "Spin" | "Auto spin" | "Stop auto spin" | "Game rules and paytable" | "Decrease bet" | "Increase bet" | "Maximum bet";

/** How long the reels turn and how long the win is shown, in place of the drawing. */
export const REELS_MS = 1_400;
export const WIN_MS = 600;

/** Joins the game of `store` and `controller` with its buttons and windows, as `GameApp` does it; the reels only take their time. */
export function withoutDrawing(host: HTMLElement, store: GameStore, controller: GameController): void {
  const nothing = (): void => undefined;
  const bridge = new AccessibilityBridge(host, {
    onRules: () => void controller.openRules(),
    onBetMinus: () => void controller.betMinus(),
    onBetPlus: () => void controller.betPlus(),
    onMaxBet: () => void controller.maxBet(),
    onSpin: () => void controller.requestSpin(),
    onAuto: () => {
      if (store.getState().autoSpin !== null) controller.requestAutoStop();
      else if (controller.openAutoSpinConfig()) autoWindow.open();
    }
  });
  const autoWindow = new AutoSpinDialog(host, {
    onCancel: () => controller.cancelAutoSpinConfig(),
    onSelect: (count) => void controller.selectAutoSpin(count),
    returnFocus: nothing
  });
  let shown: string | null = null;
  store.subscribe((state) => {
    bridge.update(state);
    if (state.phase !== "SPINNING" || state.pendingSpin === null || state.pendingSpin.spinId === shown) return;
    shown = state.pendingSpin.spinId;
    setTimeout(() => controller.onReelsStopped(), REELS_MS);
    setTimeout(() => controller.onPresentationComplete(), REELS_MS + WIN_MS);
  });
}

/**
 * Domino Slots with its buttons, its window of auto spins and its message, put together as `GameApp` does it, without the
 * drawing. Each spin waits for `answer`, unless `spin` answers it.
 */
export function openGame(spin?: SpinRequest) {
  const host = document.createElement("div");
  document.body.append(host);
  const store = new GameStore(createInitialState());
  const waiting: ((response: SpinResponse) => void)[] = [];
  let ids = 0;
  const controller = new GameController({
    store,
    createSpinId: () => `spin-${++ids}`,
    spin: spin ?? (() => new Promise((resolve) => waiting.push(resolve)))
  });
  withoutDrawing(host, store, controller);
  controller.purseHas(1_000_000);
  controller.boot();

  const slot = host.querySelector(".toast-slot")!;
  // A screen reader reads what is put into the region, also when it is the words that stood there.
  const heard: string[] = [];
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes) for (const node of addedNodes) heard.push(node.textContent ?? "");
  }).observe(slot, { childList: true });
  const button = (name: SlotsButton) => host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  return {
    controller,
    store,
    heard,
    /** The message that is seen now. */
    message: () => (slot.classList.contains("toast-visible") ? slot.textContent : null),
    button,
    isOn: (name: SlotsButton) => button(name)?.disabled === false,
    press: (name: SlotsButton = "Spin") => button(name)!.click(),
    isAutoWindowOpen: () => host.querySelector<HTMLDialogElement>("dialog.modal-auto")!.open,
    pick: (count: number) => host.querySelector<HTMLButtonElement>(`button[aria-label="${count} auto spins"]`)!.click(),
    /** Answers the spin that is on its way; a lost connection is asked a second time by the game itself. */
    answer: async (response: SpinResponse) => {
      do {
        waiting.shift()!(response);
        await vi.advanceTimersByTimeAsync(0);
      } while (waiting.length > 0);
    }
  };
}
