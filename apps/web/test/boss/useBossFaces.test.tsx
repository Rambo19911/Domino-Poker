// @vitest-environment happy-dom
import { makeBid } from "@domino-poker/core";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useBossFaces } from "../../lib/boss/useBossFaces";
import { startSpTable } from "../../lib/sp/spTable";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const start = { ...startSpTable({ numberOfRounds: 2, playerName: "Me" }, { lightning: false, eye: false }, ["A", "W", "R"]).game, currentPlayerIndex: 0 };
const cues = (faces: ReturnType<typeof useBossFaces>) => [...faces.values()].map(({ cue }) => cue?.clip.split("/").at(-1));

it("a face has its mood only while it is felt: a table drawn anew later, as when a phone is turned, does not show it again", () => {
  const { result, rerender } = renderHook(({ game }) => useBossFaces(game, true), { initialProps: { game: start } });
  expect(cues(result.current)).toEqual([undefined, undefined, undefined]);
  const bid = makeBid(start, 5);
  rerender({ game: bid });
  expect(cues(result.current)).toEqual(["architect", "warden", "raider"].map((name) => `${name}-face-suspicious.avif`));
  act(() => void vi.advanceTimersByTime(4_000));
  expect(cues(result.current)).toEqual([undefined, undefined, undefined]);
  rerender({ game: { ...bid } });
  expect(cues(result.current)).toEqual([undefined, undefined, undefined]);
});

it("a plain game has no such faces", () => {
  expect(renderHook(() => useBossFaces(makeBid(start, 5), false)).result.current.size).toBe(0);
});
