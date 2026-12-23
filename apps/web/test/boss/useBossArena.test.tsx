// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BOSS_ARENA_HASH, leaveBossArena, useBossArena } from "../../lib/boss/useBossArena";

/** The arena follows the address: one entry in the history, so the system's Back closes it. */
beforeEach(() => window.history.replaceState(null, "", "/?lang=lv"));
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

const address = (): string => window.location.pathname + window.location.search + window.location.hash;

describe("the arena and the address", () => {
  it("is closed on a plain address and on another layer's, and open on its own", () => {
    for (const [hash, open] of [["", false], ["#cup", false], ["#boss-arenas", false], [BOSS_ARENA_HASH, true]] as const) {
      window.history.replaceState(null, "", `/${hash}`);
      expect(renderHook(() => useBossArena()).result.current.open, hash).toBe(open);
    }
  });

  it("adds one entry as it opens, however often it is asked to", () => {
    const push = vi.spyOn(window.history, "pushState");
    const { result } = renderHook(() => useBossArena());
    act(() => result.current.enter());
    act(() => result.current.enter());
    expect(push).toHaveBeenCalledTimes(1);
    expect(address()).toBe("/?lang=lv#boss-arena");
    expect(result.current.open).toBe(true);
    push.mockRestore();
  });

  it("closes when the address leaves it, as the system's Back does", () => {
    const { result } = renderHook(() => useBossArena());
    act(() => result.current.enter());
    act(() => {
      window.history.replaceState(null, "", "/?lang=lv");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current.open).toBe(false);
  });

  it("takes its own entry away as it closes", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    const { result } = renderHook(() => useBossArena());
    act(() => result.current.enter());
    act(() => result.current.leave());
    expect(back).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBe(false);
    back.mockRestore();
  });

  it("only clears the address of an arena that was opened by it, and touches no other address", () => {
    const back = vi.fn();
    const replaceState = vi.fn();
    const at = (hash: string) => leaveBossArena({ state: { other: 1 }, pushState: vi.fn(), replaceState, back }, { hash, pathname: "/", search: "?lang=lv" });
    at("#cup");
    expect(replaceState).not.toHaveBeenCalled();
    at(BOSS_ARENA_HASH);
    expect(replaceState).toHaveBeenCalledWith({ other: 1 }, "", "/?lang=lv");
    expect(back).not.toHaveBeenCalled();
  });

  it("goes over the entry of a game that is no more, as after a reload, and never over that of one being played", () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => undefined);
    const { result } = renderHook(() => useBossArena());
    act(() => result.current.enter());
    act(() => result.current.enterGame());
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(back).not.toHaveBeenCalled();
    cleanup();
    const again = renderHook(() => useBossArena());
    expect(back).toHaveBeenCalledTimes(1);
    expect(again.result.current.open).toBe(true);
    back.mockRestore();
  });
});
