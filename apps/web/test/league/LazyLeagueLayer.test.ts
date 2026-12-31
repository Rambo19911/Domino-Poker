// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** How the code of the league's window comes: only when it is wanted, and again after it could not. */

const LeagueLayer = (): null => null;
/** Whether there is a connection to bring the code, and how often it was asked for. */
let isOnline = true;
let asked = 0;

const settle = (): Promise<void> => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 10))));

async function openPage(isWanted: boolean) {
  const { useLazyLeagueLayer } = await import("../../components/league/LazyLeagueLayer");
  const onFailed = vi.fn();
  const { result, rerender, unmount } = renderHook(({ wanted }) => useLazyLeagueLayer(wanted, onFailed), { initialProps: { wanted: isWanted } });
  await settle();
  const want = async (wanted: boolean): Promise<void> => {
    rerender({ wanted });
    await settle();
  };
  return { layer: () => result.current, want, rerender, unmount, onFailed };
}

beforeEach(() => {
  [isOnline, asked] = [true, 0];
  vi.resetModules();
  vi.doMock("../../components/league/LeagueLayer", () => {
    asked += 1;
    if (!isOnline) throw new Error("offline");
    return { LeagueLayer };
  });
});
afterEach(() => {
  cleanup();
  vi.doUnmock("../../components/league/LeagueLayer");
});

it("asks for nothing until it is wanted, and gives nothing once it no longer is", async () => {
  const page = await openPage(false);
  expect(asked).toBe(0);
  expect(page.layer()).toBeNull();
  await page.want(true);
  expect(page.layer()).toBe(LeagueLayer);
  await page.want(false);
  expect(page.layer()).toBeNull();
  // Here already: it is there at once.
  page.rerender({ wanted: true });
  expect(page.layer()).toBe(LeagueLayer);
  expect(page.onFailed).not.toHaveBeenCalled();
});

it("says that it did not come, and comes the next time", async () => {
  isOnline = false;
  const page = await openPage(true);
  expect(page.onFailed).toHaveBeenCalledOnce();
  expect(page.layer()).toBeNull();
  await page.want(false);
  isOnline = true;
  await page.want(true);
  expect(page.layer()).toBe(LeagueLayer);
  expect(page.onFailed).toHaveBeenCalledOnce();
});

it("tells nobody of it who no longer waits", async () => {
  isOnline = false;
  const page = await openPage(false);
  page.rerender({ wanted: true });
  page.rerender({ wanted: false });
  await settle();
  expect(page.onFailed).not.toHaveBeenCalled();
});
