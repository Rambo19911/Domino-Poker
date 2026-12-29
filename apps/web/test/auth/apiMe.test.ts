// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiMe } from "../../lib/auth/authApi";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the question who the player is", () => {
  it("is given up when nobody answers it for ten seconds: then it can be asked again", async () => {
    const asked: AbortSignal[] = [];
    // A server that takes the request and says nothing.
    vi.stubGlobal("fetch", (_: string, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => {
      asked.push(signal);
      signal.addEventListener("abort", () => reject(signal.reason));
    }));
    const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      expect(ms).toBe(10_000);
      const ends = new AbortController();
      queueMicrotask(() => ends.abort(new DOMException("too late", "TimeoutError")));
      return ends.signal;
    });
    await expect(apiMe("token")).resolves.toEqual({ ok: false, status: 0, error: "network_error" });
    expect([asked.length, limit.mock.calls.length]).toEqual([1, 1]);
  });
});
