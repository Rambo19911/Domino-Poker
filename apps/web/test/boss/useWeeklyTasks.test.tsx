// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useWeeklyTasks } from "../../lib/weekly/useWeeklyTasks";
import { apiClaimWeeklyTask, apiWeeklyTasks } from "../../lib/weekly/weeklyApi";
import { weeklyTasks } from "./weeklyTasks";

/** The weekly tasks while a screen stays open: the week ends, and a reward is asked for more than once. */
vi.mock("../../lib/weekly/weeklyApi", () => ({ apiWeeklyTasks: vi.fn(), apiClaimWeeklyTask: vi.fn() }));

const getToken = () => "token";
const NOW = Date.parse("2026-12-20T23:59:00Z");
const offline = { ok: false, status: 0, error: "network_error" } as const;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.mocked(apiWeeklyTasks).mockResolvedValue({ ok: true, data: weeklyTasks({ boss30: { progress: 1, claimable: true } }, 60) });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("the end of the week", () => {
  it("is told as an instant, and the new week's tasks are asked for when it comes, once", async () => {
    const { result } = renderHook(() => useWeeklyTasks(getToken, true));
    await pass(0);
    expect(result.current.resetAt).toBe(NOW + 60_000);
    vi.mocked(apiWeeklyTasks).mockResolvedValue({ ok: true, data: weeklyTasks({}, 604_800) });
    await pass(59_000);
    expect(apiWeeklyTasks).toHaveBeenCalledTimes(1);
    await pass(1_000);
    expect(apiWeeklyTasks).toHaveBeenCalledTimes(2);
    expect(result.current.anyClaimable).toBe(false);
    expect(result.current.resetAt).toBe(NOW + 60_000 + 604_800_000);
    await pass(3_600_000);
    expect(apiWeeklyTasks).toHaveBeenCalledTimes(2);
  });

  it("is asked for again when the server did not answer", async () => {
    const { result } = renderHook(() => useWeeklyTasks(getToken, true));
    await pass(0);
    vi.mocked(apiWeeklyTasks).mockResolvedValue(offline);
    await pass(60_000);
    expect(result.current.anyClaimable).toBe(true);
    vi.mocked(apiWeeklyTasks).mockResolvedValue({ ok: true, data: weeklyTasks() });
    await pass(30_000);
    expect(result.current.anyClaimable).toBe(false);
  });

  it("asks nothing more once the screen is gone", async () => {
    const { unmount } = renderHook(() => useWeeklyTasks(getToken, true));
    await pass(0);
    unmount();
    await pass(120_000);
    expect(apiWeeklyTasks).toHaveBeenCalledTimes(1);
  });

  it("is unknown to a guest, who is asked for nothing", async () => {
    const { result } = renderHook(() => useWeeklyTasks(() => undefined, false));
    await pass(700_000_000);
    expect(result.current.resetAt).toBeNull();
    expect(apiWeeklyTasks).not.toHaveBeenCalled();
  });
});

describe("a reward claimed in another tab", () => {
  it("shows as claimed here after the one press that adds nothing", async () => {
    const { result } = renderHook(() => useWeeklyTasks(getToken, true));
    await pass(0);
    const state = weeklyTasks({ boss30: { progress: 1, claimed: true } });
    vi.mocked(apiClaimWeeklyTask).mockResolvedValue({ ok: true, data: { awarded: 0, balance: 151_000, alreadyClaimed: true, state } });
    await act(async () => {
      expect(await result.current.claim("boss30")).toMatchObject({ awarded: 0, balance: 151_000 });
    });
    expect(result.current.state).toEqual(state);
    expect(result.current.anyClaimable).toBe(false);
  });
});
