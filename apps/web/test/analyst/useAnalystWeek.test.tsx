// @vitest-environment happy-dom
import type { AnalystWeek } from "@domino-poker/shared";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { lastWeek, thisWeek } from "./week";

/** How the Analyst's ranking and its words come to the leaderboard. */

/** The requests that wait for their answer, by what was asked; and who asked. */
let waiting: Map<string, (week: AnalystWeek) => void>;
let tokens: (string | null)[];

async function openRanking() {
  const { useAnalystWeek } = await import("../../lib/analyst/useAnalystWeek");
  const getToken = (): string => "own-token";
  return renderHook(() => useAnalystWeek(getToken, "en")).result;
}

beforeEach(() => {
  [waiting, tokens] = [new Map(), []];
  vi.resetModules();
  vi.stubGlobal("fetch", (address: string, { headers }: RequestInit) => {
    tokens.push(new Headers(headers).get("authorization"));
    return new Promise((answer) => waiting.set(new URL(address).search, (week) => answer(Response.json(week))));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.doUnmock("../../lib/analyst/texts");
});

it("says who asks, so that the own place comes too", async () => {
  await openRanking();
  expect(tokens).toEqual(["Bearer own-token"]);
});

it("shows the week that was asked for last, also when the answers come the other way round", async () => {
  const ranking = await openRanking();
  act(() => ranking.current.show("last"));
  act(() => ranking.current.show("this"));
  await act(async () => waiting.get("?of=this")!(thisWeek()));
  await waitFor(() => expect(ranking.current.said).toMatchObject({ status: "ready", week: { shown: "this" } }));
  await act(async () => {
    waiting.get("?of=last")!(lastWeek());
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(ranking.current.said).toMatchObject({ week: { shown: "this" } });
});

it("is missing when its words did not come", async () => {
  vi.doMock("../../lib/analyst/texts", () => {
    throw new Error("offline");
  });
  const ranking = await openRanking();
  expect(ranking.current.isMissing).toBe(false);
  await waitFor(() => expect(ranking.current.isMissing).toBe(true));
  expect(ranking.current.words).toBeUndefined();
});
