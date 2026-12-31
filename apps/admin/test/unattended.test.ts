// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** The server prolongs the sign-in at each request that does not say that nobody is at the page. */

const MINUTE = 60_000;
let api: typeof import("../lib/api");
let unattended: boolean[];

beforeEach(async () => {
  vi.useFakeTimers();
  unattended = [];
  vi.stubGlobal("fetch", async (_url: string, { headers }: RequestInit) => {
    unattended.push(new Headers(headers).has("X-Unattended"));
    return Response.json({ authenticated: true });
  });
  // The page is opened anew.
  vi.resetModules();
  api = await import("../lib/api");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("a page that was just opened is used; left alone, it says so with everything it asks", async () => {
  await api.apiSession();
  vi.advanceTimersByTime(MINUTE);
  await api.apiCup();
  vi.advanceTimersByTime(1);
  await api.apiCup();
  await api.apiSwitches();
  expect(unattended).toEqual([false, false, true, true]);
});

it.each(["pointerdown", "keydown", "wheel"])("somebody is at it again (%s), also where the page keeps the event to itself", async (sign) => {
  vi.advanceTimersByTime(5 * 60 * MINUTE);
  await api.apiCup();
  const field = document.body.appendChild(document.createElement("input"));
  field.addEventListener(sign, (event) => event.stopPropagation());
  field.dispatchEvent(new Event(sign, { bubbles: true }));
  await api.apiCup();
  vi.advanceTimersByTime(MINUTE + 1);
  await api.apiCup();
  expect(unattended).toEqual([true, false, true]);
});
