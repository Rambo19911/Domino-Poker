// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { AuthResult } from "../../lib/auth/authApi";
import { useWeeklyTasks } from "../../lib/weekly/useWeeklyTasks";
import type { WeeklyClaimView, WeeklyTasksView } from "../../lib/weekly/weeklyApi";
import { weeklyTasks } from "../boss/weeklyTasks";

/** A claim and a question that cross on their way: a box that was paid must not stay in the lobby. */

const waits = weeklyTasks({ boss30: { progress: 1, claimable: true } });
const taken = weeklyTasks({ boss30: { progress: 1, claimed: true } });
const load = vi.hoisted(() => vi.fn<() => Promise<AuthResult<WeeklyTasksView>>>());
const claim = vi.hoisted(() => vi.fn<() => Promise<AuthResult<WeeklyClaimView>>>());
vi.mock("../../lib/weekly/weeklyApi", () => ({ apiWeeklyTasks: load, apiClaimWeeklyTask: claim }));

const getToken = () => "token";

beforeEach(() => {
  load.mockReset().mockResolvedValue({ ok: true, data: waits });
  claim.mockReset();
});
afterEach(cleanup);

async function lobby() {
  const { result } = renderHook(() => useWeeklyTasks(getToken, true));
  await act(async () => undefined);
  expect(result.current.anyClaimable).toBe(true);
  return result;
}

it("asks again when something was asked while a claim was on its way: that answer may be from before it", async () => {
  const result = await lobby();
  let pay = (): void => undefined;
  claim.mockReturnValue(new Promise((resolve) => (pay = () => resolve({ ok: true, data: { awarded: 150_000, balance: 155_000, alreadyClaimed: false, state: taken } }))));
  await act(async () => {
    const claimed = result.current.claim("boss30");
    // The server hears this first, and knows of no claim yet.
    await result.current.refresh();
    load.mockResolvedValue({ ok: true, data: taken });
    pay();
    expect(await claimed).toMatchObject({ awarded: 150_000 });
  });
  expect([load.mock.calls.length, result.current.anyClaimable]).toEqual([3, false]);
});

it("asks nothing more when nothing crossed it: the claim's own answer says how it stands", async () => {
  const result = await lobby();
  claim.mockResolvedValue({ ok: true, data: { awarded: 150_000, balance: 155_000, alreadyClaimed: false, state: taken } });
  await act(async () => void (await result.current.claim("boss30")));
  expect([load.mock.calls.length, result.current.anyClaimable]).toEqual([1, false]);
});
