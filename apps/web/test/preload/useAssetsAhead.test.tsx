// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_TOKEN_STORAGE_KEY } from "../../lib/auth/useAuthUser";
import { useAssetsAhead } from "../../lib/preload/useAssetsAhead";
import type { UsePlayerStore } from "../../lib/store/usePlayerStore";

const MB = 1024 * 1024;
const GUEST: Pick<UsePlayerStore, "worn" | "season" | "status"> = { status: "ready", worn: null, season: undefined };
const loadCode = vi.fn(async () => undefined);
/** Every file is this large. */
let size = 1;
const asked = (): string[] => vi.mocked(fetch).mock.calls.map(([path]) => String(path));
const rest = () => vi.advanceTimersByTimeAsync(10_000);
const open = (inLobby = true, store = GUEST) => renderHook((props: { readonly inLobby: boolean; readonly store: typeof GUEST }) => useAssetsAhead(props.store, props.inLobby, loadCode), { initialProps: { inLobby, store } });
const network = (connection: object | undefined) => vi.stubGlobal("navigator", { connection });
const phone = (matches: boolean) => vi.spyOn(window, "matchMedia").mockReturnValue({ matches } as MediaQueryList);

beforeEach(() => {
  vi.useFakeTimers();
  size = 1;
  loadCode.mockClear();
  phone(false);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, blob: async () => ({ size }) })));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("loading ahead", () => {
  it("begins once the lobby is at rest, with low priority, and takes what earlier visits kept", async () => {
    open();
    expect(asked()).toEqual([]);
    await rest();
    expect(asked().length).toBeGreaterThan(100);
    expect(vi.mocked(fetch).mock.calls[0]![1]).toEqual({ priority: "low", cache: "force-cache" });
    expect(loadCode).toHaveBeenCalledOnce();
  });

  it("brings the parcels only to who has an account", async () => {
    const parcels = (): readonly string[] => asked().filter((path) => path.includes("parcel"));
    // As the store has it for a guest, who wears nothing.
    const store: typeof GUEST = { ...GUEST, worn: { loadout: {}, public: {}, saved: false } };
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "");
    open(true, store);
    await rest();
    expect(parcels()).toEqual([]);
    vi.mocked(fetch).mockClear();
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "a token");
    open(true, store);
    expect(asked()).toEqual([]);
    await rest();
    expect(parcels()).toHaveLength(30);
  });

  it("waits until the page has loaded", async () => {
    const state = vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
    open();
    await rest();
    expect(asked()).toEqual([]);
    state.mockReturnValue("complete");
    window.dispatchEvent(new Event("load"));
    await rest();
    expect(asked().length).toBeGreaterThan(100);
  });

  it.each([{ saveData: true }, { effectiveType: "2g" }, { effectiveType: "3g" }])("does not begin on %o", async (connection) => {
    network(connection);
    open();
    await rest();
    expect(asked()).toEqual([]);
    expect(loadCode).not.toHaveBeenCalled();
  });

  it.each([undefined, { saveData: false, effectiveType: "4g" }])("begins on %o", async (connection) => {
    network(connection);
    open();
    await rest();
    expect(asked().length).toBeGreaterThan(100);
  });

  it("does not begin during a game, nor before it is known what the player wears", async () => {
    open(false);
    open(true, { ...GUEST, status: "loading" });
    await rest();
    expect(asked()).toEqual([]);
  });

  it("asks for nothing twice when the lobby is come back to", async () => {
    const page = open();
    await rest();
    const before = asked().length;
    page.rerender({ inLobby: false, store: GUEST });
    page.rerender({ inLobby: true, store: GUEST });
    await rest();
    expect(asked()).toHaveLength(before);
  });

  it("brings at most about 10 MB to a computer and 6.5 MB to a phone", async () => {
    size = MB / 8;
    open();
    await rest();
    const computer = asked().length;
    vi.mocked(fetch).mockClear();
    phone(true);
    open();
    await rest();
    expect([computer, asked().length]).toEqual([85, 57]);
  });
});
