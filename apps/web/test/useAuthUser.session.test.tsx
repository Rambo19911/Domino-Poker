// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as authApi from "../lib/auth/authApi";
import { RETRY_DELAYS_MS } from "../lib/auth/retryUnanswered";
import { AUTH_TOKEN_STORAGE_KEY, useAuthUser } from "../lib/auth/useAuthUser";
import { PUBLIC_KEY } from "./publicKey";

// A page that comes while nobody can say who the player is (the server restarts for an
// update, the network is lost, the page is loaded again under the request) must not sign
// the player out: only the server's own "no" does that.

vi.mock("../lib/auth/authApi", () => ({ apiMe: vi.fn() }));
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
});
