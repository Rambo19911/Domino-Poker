// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DominoTile } from "@domino-poker/core";
import type { MpGameTableView, MpTrickPlay } from "../../lib/mp/gameTableView";
import { useTrickFreeze } from "../../lib/mp/useTrickFreeze";

function play(side1: number, side2: number): MpTrickPlay {
  return {
    gameSeatIndex: 0,
    visualSeat: 0,
    displayId: undefined,
    isAI: false,
    tile: { side1, side2 } as DominoTile,
    declaredNumber: undefined
  };
}

type Input = {
  phase?: MpGameTableView["phase"];
  completedTrickCount: number;
  lastCompletedTrick: readonly MpTrickPlay[] | undefined;
  trick: readonly MpTrickPlay[];
};

const liveTrick = [play(1, 1)];
const completed = [play(2, 2), play(3, 3), play(4, 4), play(5, 5)];

function renderFreeze(initial: Input) {
  return renderHook(({ table }: { table: Input }) => useTrickFreeze({ phase: "playing", ...table }), {
    initialProps: { table: initial }
  });
}

describe("useTrickFreeze (client trick-completion hold)", () => {
  beforeEach(() => vi.useFakeTimers());
  // cleanup() PIRMS useRealTimers(): hooka cleanup (clearTimeout) jānostrādā, kamēr
  // fake pulkstenis vēl aktīvs (nav globāla afterEach → RTL auto-cleanup neizpildās).
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("does NOT freeze on initial mount even when completedTrickCount is already nonzero", () => {
    const { result } = renderFreeze({ completedTrickCount: 3, lastCompletedTrick: completed, trick: liveTrick });
    expect(result.current.frozen).toBe(false);
    expect(result.current.displayTrick).toBe(liveTrick); // rāda dzīvo triku, ne aizturēto
  });

  it("freezes the last completed trick when completedTrickCount increases, then clears after 1500ms", () => {
    const { result, rerender } = renderFreeze({ completedTrickCount: 0, lastCompletedTrick: undefined, trick: liveTrick });
    expect(result.current.frozen).toBe(false);

    // Triks pabeigts: skaitlis pieaug, serveris jau notīrīja `trick` ([]).
    act(() => rerender({ table: { completedTrickCount: 1, lastCompletedTrick: completed, trick: [] } }));
    expect(result.current.frozen).toBe(true);
    expect(result.current.displayTrick).toBe(completed); // aizturēts pabeigtais triks

    act(() => vi.advanceTimersByTime(1499));
    expect(result.current.frozen).toBe(true); // vēl aizturēts
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.frozen).toBe(false); // izgaisis pēc 1500 ms
    expect(result.current.displayTrick).toEqual([]); // atgriežas pie dzīvā (tukšā) trika
  });

  it("does NOT freeze when completedTrickCount is unchanged (re-render with same count)", () => {
    const { result, rerender } = renderFreeze({ completedTrickCount: 2, lastCompletedTrick: completed, trick: liveTrick });
    act(() => rerender({ table: { completedTrickCount: 2, lastCompletedTrick: completed, trick: liveTrick } }));
    expect(result.current.frozen).toBe(false);
  });

  it("never yields an empty displayTrick on the completion render (no remount/reload flash)", () => {
    // Reģistrē KATRU rendera `displayTrick` garumu, t.sk. starprenderi. Bez sinhronā
    // iesaldējuma triku-pabeidzošais renderis dotu `[]` (frozenTrick vēl null) → `.playedWrap`
    // pazustu → visi kauliņi montētos no jauna ("pārlādes" efekts MP galdā).
    const lengths: number[] = [];
    const { rerender } = renderHook(
      ({ table }: { table: Input }) => {
        const r = useTrickFreeze({ phase: "playing", ...table });
        lengths.push(r.displayTrick.length);
        return r;
      },
      { initialProps: { table: { completedTrickCount: 0, lastCompletedTrick: undefined, trick: liveTrick } as Input } }
    );
    lengths.length = 0; // ignorē sākotnējos mount renderus
    act(() => rerender({ table: { completedTrickCount: 1, lastCompletedTrick: completed, trick: [] } }));
    expect(lengths).not.toContain(0); // nekad netukšojas → 3 esošie kauliņi paliek mountēti
    expect(lengths.every((n) => n === completed.length)).toBe(true);
  });

  it("leaves the last trick of a match on the table: no other comes that needs its place, until a new match begins", () => {
    const whole = { completedTrickCount: 7, lastCompletedTrick: completed, trick: [] };
    const { result, rerender } = renderFreeze({ completedTrickCount: 6, lastCompletedTrick: undefined, trick: liveTrick });
    act(() => rerender({ table: { ...whole, phase: "roundEnd" } }));
    act(() => vi.advanceTimersByTime(800));
    act(() => rerender({ table: { ...whole, phase: "gameEnd" } }));
    act(() => vi.advanceTimersByTime(60_000));
    expect([result.current.frozen, result.current.displayTrick]).toEqual([true, completed]);
    act(() => rerender({ table: { completedTrickCount: 0, lastCompletedTrick: undefined, trick: [] } }));
    expect([result.current.frozen, result.current.displayTrick]).toEqual([false, []]);
  });

  it("does not lay a trick back that was off the table as the match ended", () => {
    const whole = { completedTrickCount: 7, lastCompletedTrick: completed, trick: [] };
    const { result, rerender } = renderFreeze({ completedTrickCount: 6, lastCompletedTrick: undefined, trick: liveTrick });
    act(() => rerender({ table: { ...whole, phase: "roundEnd" } }));
    act(() => vi.advanceTimersByTime(1600));
    act(() => rerender({ table: { ...whole, phase: "gameEnd" } }));
    expect([result.current.frozen, result.current.displayTrick]).toEqual([false, []]);
  });
});
