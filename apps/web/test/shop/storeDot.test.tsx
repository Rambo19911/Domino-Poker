// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePlayerStore, useStoreDot } from "../../lib/store/usePlayerStore";
import { PUBLIC_KEY } from "../publicKey";

const CHEAPEST = 8_000;
let owned: string[];
const getToken = () => "token-1";
const applyBalance = vi.fn();
const user = { id: "u1", publicKey: PUBLIC_KEY, username: "Tester", avatar: "avatar-01" };

async function dot(balance: number | null) {
  const view = renderHook(() => {
    const store = usePlayerStore({ status: balance === null ? "anonymous" : "authenticated", user: balance === null ? null : user, getToken, applyBalance });
    return useStoreDot(store, balance);
  });
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
  return view.result;
}

beforeEach(() => {
  owned = [];
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.endsWith("/store/owned") ? { owned } : { loadout: {}, public: {}, saved: false })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the dot on the store's button", () => {
  it("shows to an account that owns nothing and has the coins for the cheapest item", async () => {
    expect((await dot(CHEAPEST)).current.shown).toBe(true);
  });

  it("does not show with fewer coins, nor to a guest, and then asks the server nothing", async () => {
    expect((await dot(CHEAPEST - 1)).current.shown).toBe(false);
    expect((await dot(null)).current.shown).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not show to who owns something", async () => {
    owned = ["theme.rain"];
    expect((await dot(CHEAPEST)).current.shown).toBe(false);
  });

  it("is gone for good once the store has been opened", async () => {
    const first = await dot(CHEAPEST);
    act(() => first.current.seen());
    expect(first.current.shown).toBe(false);
    expect((await dot(CHEAPEST)).current.shown).toBe(false);
    expect(window.localStorage.getItem("domino-poker-store-seen")).toBe("1");
  });

  it("goes for the visit even where the browser keeps nothing", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    const view = await dot(CHEAPEST);
    act(() => view.current.seen());
    expect(view.current.shown).toBe(false);
  });
});
