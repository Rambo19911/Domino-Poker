// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as authApi from "../lib/auth/authApi";
import { RETRY_DELAYS_MS } from "../lib/auth/retryUnanswered";
import { ASK_AGAIN_MS, AUTH_TOKEN_STORAGE_KEY, useAuthUser } from "../lib/auth/useAuthUser";
import { PUBLIC_KEY } from "./publicKey";

// A page that comes while nobody can say who the player is (the server restarts for an
// update, the network is lost, the page is loaded again under the request) must not sign
// the player out: only the server's own "no" does that.

vi.mock("../lib/auth/authApi", () => ({ apiMe: vi.fn(), apiLogin: vi.fn(), apiLogout: vi.fn() }));
const mockedMe = vi.mocked(authApi.apiMe);

const known = {
  ok: true as const,
  data: { user: { id: "u1", publicKey: PUBLIC_KEY, username: "Rihards", avatar: "avatar-01" }, stats: null, language: "en" as const, rankBadge: null, balance: 5_000 }
};
const failed = (status: number) => ({ ok: false as const, status, error: "failed" });
const stored = () => window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, "tok");
});
afterEach(() => vi.useRealTimers());

describe("the sign-in of a page that comes", () => {
  it.each([0, 502])("outlives a server that does not answer (%i), and is asked for again", async (status) => {
    mockedMe.mockResolvedValueOnce(failed(status)).mockResolvedValueOnce(known);
    const { result } = renderHook(() => useAuthUser());
    await pass(0);
    expect([result.current.status, result.current.token, stored()]).toEqual(["loading", "tok", "tok"]);
    await pass(RETRY_DELAYS_MS[0]!);
    expect([result.current.status, result.current.user?.username, stored()]).toEqual(["authenticated", "Rihards", "tok"]);
  });

  it("is kept for the next page when nobody ever answers; this one goes on as a guest's", async () => {
    mockedMe.mockResolvedValue(failed(0));
    const { result } = renderHook(() => useAuthUser());
    await pass(RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0));
    expect([result.current.status, stored()]).toEqual(["anonymous", "tok"]);
  });

  it.each([429, 500])("is kept when the server answers with a failure of its own (%i)", async (status) => {
    mockedMe.mockResolvedValue(failed(status));
    const { result } = renderHook(() => useAuthUser());
    await pass(0);
    expect([result.current.status, stored()]).toEqual(["anonymous", "tok"]);
  });

  it("ends when the server does not know it", async () => {
    mockedMe.mockResolvedValue(failed(401));
    const { result } = renderHook(() => useAuthUser());
    await pass(0);
    expect([result.current.status, result.current.token, stored()]).toEqual(["anonymous", null, ""]);
  });

  /** Nobody answers for so long that the page goes on as a guest's. */
  const asGuest = async () => {
    mockedMe.mockResolvedValue(failed(0));
    const { result } = renderHook(() => useAuthUser());
    await pass(RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0));
    expect(result.current.status).toBe("anonymous");
    mockedMe.mockClear();
    return result;
  };

  it("comes by itself once somebody answers, however late", async () => {
    const result = await asGuest();
    await pass(ASK_AGAIN_MS);
    expect([mockedMe.mock.calls.length, result.current.status]).toEqual([1, "anonymous"]);
    mockedMe.mockResolvedValue(known);
    await pass(ASK_AGAIN_MS);
    expect([result.current.status, result.current.user?.username, result.current.language]).toEqual(["authenticated", "Rihards", "en"]);
    mockedMe.mockClear();
    await pass(3 * ASK_AGAIN_MS);
    expect(mockedMe).not.toHaveBeenCalled();
  });

  it("comes at once when the network is back", async () => {
    const result = await asGuest();
    mockedMe.mockResolvedValue(known);
    await act(async () => void window.dispatchEvent(new Event("online")));
    expect(result.current.status).toBe("authenticated");
  });

  it("is not asked for on the page of somebody who has no account, nor after it was ended", async () => {
    mockedMe.mockResolvedValue(failed(401));
    renderHook(() => useAuthUser());
    await pass(0);
    mockedMe.mockClear();
    await act(async () => void window.dispatchEvent(new Event("online")));
    await pass(3 * ASK_AGAIN_MS);
    expect(mockedMe).not.toHaveBeenCalled();
  });
});

describe("a tab whose session has ended, beside one where somebody has signed in since", () => {
  const tab = () => renderHook(() => useAuthUser()).result;
  type Tab = ReturnType<typeof tab>;
  const shows = ({ current }: Tab) => [current.status, current.user?.username, current.token];

  /** Two tabs of Rihards; in the second they log out, and `next` signs in. */
  const twoTabs = async (next: string) => {
    const nameOf = new Map([["tok", "Rihards"]]);
    mockedMe.mockImplementation(async (token) => {
      const username = nameOf.get(token);
      return username === undefined ? failed(401) : { ok: true, data: { ...known.data, user: { ...known.data.user, id: username, username } } };
    });
    vi.mocked(authApi.apiLogout).mockImplementation(async (token) => void nameOf.delete(token));
    vi.mocked(authApi.apiLogin).mockImplementation(async ({ username }) => {
      nameOf.set("new", username);
      return { ok: true, data: { token: "new", user: { ...known.data.user, id: username, username } } };
    });
    const [old, used] = [tab(), tab()];
    await pass(0);
    await act(async () => void (await used.current.logout()));
    await act(async () => void (await used.current.login({ username: next, password: "p" })));
    expect([shows(old), shows(used), stored()]).toEqual([["authenticated", "Rihards", "tok"], ["authenticated", next, "new"], "new"]);
    return { old, used };
  };

  it.each(["Anna", "Rihards"])("becomes a guest's when the server refuses it, and %s stays signed in", async (next) => {
    const { old, used } = await twoTabs(next);
    act(() => old.current.refresh());
    await pass(0);
    const loadedAgain = tab();
    await pass(0);
    expect([shows(old), shows(used), shows(loadedAgain)]).toEqual([["anonymous", undefined, null], ["authenticated", next, "new"], ["authenticated", next, "new"]]);
  });

  it("logs out itself alone", async () => {
    const { old } = await twoTabs("Anna");
    await act(async () => void (await old.current.logout()));
    expect([shows(old), stored()]).toEqual([["anonymous", undefined, null], "new"]);
  });

  it("ends for both when it is the session they share", async () => {
    const { old, used } = await twoTabs("Anna");
    const third = tab();
    await pass(0);
    await act(async () => void (await third.current.logout()));
    act(() => used.current.refresh());
    await pass(0);
    expect([shows(third), shows(used), stored()]).toEqual([["anonymous", undefined, null], ["anonymous", undefined, null], ""]);
    expect(old.current.status).toBe("authenticated");
  });
});
