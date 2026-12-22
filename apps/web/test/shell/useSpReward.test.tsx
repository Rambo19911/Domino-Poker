// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reloadGate } from "../../lib/pwa/reloadGate";
import { useSpReward } from "../../lib/shell/useSpReward";

const RESULT = {
  placement: 1,
  bidMet: 1,
  bidExceeded: 1,
  bidMissed: 0,
  rounds: [
    { bid: 3, made: true },
    { bid: 1, made: false }
  ]
};
const started = async () => ({ ok: true, data: { gameToken: "game-1" } }) as const;

describe("the single-player reward through a server's restart", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reloadGate.setPlace("free");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    reloadGate.setPlace("unknown");
  });

  it("claims with the same token until the server answers, and lets no reload cut it off", async () => {
    const claims: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        claims.push(JSON.parse(init.body as string));
        if (claims.length === 1) throw new TypeError("Failed to fetch");
        if (claims.length === 2) return new Response("", { status: 502 });
        return Response.json({ recorded: true, coinsAwarded: 100, balance: 900 });
      })
    );
    const { result } = renderHook(() => useSpReward(() => "account"));
    act(() => result.current.begin(started));
    act(() => result.current.finish(RESULT));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.award).toBeNull();
    expect(reloadGate.isOpen()).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(claims).toEqual(Array(3).fill({ gameToken: "game-1", ...RESULT }));
    expect(result.current.award).toBe(100);
    expect(result.current.tasksRefreshSignal).toBe(1);
    expect(reloadGate.isOpen()).toBe(true);
  });
});
