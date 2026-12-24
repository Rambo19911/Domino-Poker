// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useGameBack, useLayerAddress } from "../../lib/shell/useLayerAddress";

/** Two layers over one lobby, each with an address and history entries of its own. */
const useLayers = () => ({
  red: useLayerAddress("#red", { layer: "redLayer", game: "redGame" }),
  blue: useLayerAddress("#blue", { layer: "blueLayer", game: "blueGame" })
});

let back: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  window.history.replaceState(null, "", "/?lang=lv");
  back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const opened = () => {
  const { result } = renderHook(useLayers);
  return { layers: () => result.current, open: () => [result.current.red.open, result.current.blue.open] };
};
/** The address and the entry are another's now, as after the system's Back or Forward. */
const arriveAt = (address: string, state: unknown = null): void =>
  act(() => {
    window.history.replaceState(state, "", address);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });

describe("two layers and one address", () => {
  it("opens the layer the address names, and no other", () => {
    window.history.replaceState(null, "", "/#blue");
    expect(opened().open()).toEqual([false, true]);
  });

  it("closes the layer that was open as another is entered, and Back leads to it again", () => {
    const { layers, open } = opened();
    act(() => layers().red.enter());
    expect(open()).toEqual([true, false]);
    act(() => layers().blue.enter());
    expect(open()).toEqual([false, true]);
    expect(window.location.hash).toBe("#blue");
    arriveAt("/#red", { redLayer: true });
    expect(open()).toEqual([true, false]);
  });

  it("goes back over the entry of its own layer only", () => {
    const { layers } = opened();
    act(() => layers().red.enter());
    act(() => layers().blue.leave());
    expect(back).not.toHaveBeenCalled();
    act(() => layers().red.leave());
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("only clears the address of a layer that was opened by it", () => {
    window.history.replaceState({ other: 1 }, "", "/?lang=lv#red");
    const { layers, open } = opened();
    act(() => layers().red.leave());
    expect(back).not.toHaveBeenCalled();
    expect(window.location.search + window.location.hash).toBe("?lang=lv");
    expect(window.history.state).toEqual({ other: 1 });
    expect(open()).toEqual([false, false]);
  });
});

describe("a game over a layer", () => {
  it("has an entry of its own at the layer's address, which leaving the game goes back over, once", () => {
    const { layers, open } = opened();
    act(() => layers().red.enter());
    act(() => layers().red.enterGame());
    expect(window.history.state).toEqual({ redGame: true });
    expect(open()).toEqual([true, false]);
    act(() => layers().red.leaveGame());
    act(() => layers().red.leaveGame());
    expect(back).toHaveBeenCalledTimes(1);
    arriveAt("/#red", { redLayer: true });
    expect(open()).toEqual([true, false]);
  });

  it("asks at Back whether it goes on, and goes forward to its entry again if it does", () => {
    const forward = vi.spyOn(window.history, "forward").mockImplementation(() => undefined);
    const onBack = vi.fn<() => "stay" | "leave">().mockReturnValue("stay");
    const { rerender } = renderHook(({ played }) => useGameBack("redGame", played, onBack), { initialProps: { played: false } });
    arriveAt("/#red");
    expect(onBack).not.toHaveBeenCalled();
    rerender({ played: true });
    arriveAt("/#red", { redGame: true });
    expect(onBack).not.toHaveBeenCalled();
    arriveAt("/#red", { redLayer: true });
    expect(forward).toHaveBeenCalledTimes(1);
    onBack.mockReturnValue("leave");
    arriveAt("/#red", { redLayer: true });
    expect(onBack).toHaveBeenCalledTimes(2);
    expect(forward).toHaveBeenCalledTimes(1);
  });
});
