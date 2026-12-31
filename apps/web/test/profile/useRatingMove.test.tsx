// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { viewer } from "../../lib/friends/viewer";
import { useRatingMove } from "../../lib/profile/useRatingMove";
import { keyOf } from "../publicKey";

const LONG = { timeout: 4_000 };
/** The questions, each answered when the test says so. */
let questions: { readonly match: string | null; readonly answer: (change: number) => void }[];
beforeEach(() => {
  questions = [];
  vi.stubGlobal("fetch", (url: string) => new Promise<Response>((resolve) => {
    const answer = (change: number): void => resolve(Response.json({ rating: { now: 1000 + change, change } }));
    questions.push({ match: new URL(url, "http://localhost").searchParams.get("match"), answer });
  }));
  act(() => viewer.is({ token: "token-1", key: keyOf("Marta") }));
});
afterEach(() => {
  cleanup();
  act(() => viewer.is(null));
  vi.unstubAllGlobals();
});

it("asks once for a game, also when the page is drawn twice and signs in anew", async () => {
  const { result } = renderHook(() => useRatingMove("one", true), { wrapper: StrictMode });
  act(() => viewer.is({ token: "token-2", key: keyOf("Marta") }));
  expect(questions).toHaveLength(1);
  questions[0]!.answer(5);
  // Its words come with it, in every language.
  await waitFor(() => expect(result.current).toEqual({ now: 1005, change: 5 }), LONG);
  expect(questions).toHaveLength(1);
});

it("says nothing of the last game once the next is played, and asks again as that one ends", async () => {
  const { result, rerender } = renderHook(({ match, isOver }) => useRatingMove(match, isOver), { initialProps: { match: "one", isOver: true } });
  questions[0]!.answer(5);
  await waitFor(() => expect(result.current).toEqual({ now: 1005, change: 5 }), LONG);
  rerender({ match: "two", isOver: false });
  expect(result.current).toBeNull();
  expect(questions).toHaveLength(1);
  rerender({ match: "two", isOver: true });
  expect(result.current).toBeNull();
  questions[1]!.answer(-3);
  await waitFor(() => expect(result.current).toEqual({ now: 997, change: -3 }), LONG);
  expect(questions[1]!.match).toBe("two");
});
