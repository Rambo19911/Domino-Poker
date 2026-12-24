// @vitest-environment happy-dom
import type { WheelSpinAnswer, WheelStop, WheelView } from "@domino-poker/shared";
import { spinCoins } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { SpinReply } from "../../lib/daily/rewardsApi";
import { useSpin } from "../../lib/daily/useSpin";
import { holdClock, wantMotion } from "../slam/table";

const REF = "wheel:20261224:1";
const VIEW: WheelView = { day: "20261224", earned: 2, used: 1, next: "wheel:20261224:2", goldenDays: 1, goldenReady: 0 };
const spun = (...stops: readonly WheelStop[]): { readonly kind: "spun"; readonly answer: WheelSpinAnswer } => ({
  kind: "spun",
  answer: { spin: { ref: REF, stops, coins: spinCoins(stops) }, balance: 70_000, wheel: VIEW }
});

const loadPlace = vi.spyOn(soundEffects, "loadPlace");
const play = vi.spyOn(soundEffects, "play");
const onBalanceChange = vi.fn<(balance: number) => void>();
const heard = () => play.mock.calls.map(([name]) => name);
const PAID = ["wheelPrize", "coinClaim"];

/** The hook, and an answer that comes when the test lets it. */
function start() {
  let answer: (reply: SpinReply) => void = () => undefined;
  const spin = vi.fn((_ref: string) => new Promise<SpinReply>((resolve) => (answer = resolve)));
  const { result, unmount } = renderHook(() => useSpin({ spin, onBalanceChange }), { wrapper: StrictMode });
  act(() => void result.current.start(REF));
  return { result, unmount, spin, phase: () => result.current.now.phase, answers: (reply: SpinReply) => act(async () => answer(reply)) };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
function hide(hidden: boolean): void {
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
}

beforeEach(() => {
  holdClock();
  wantMotion(true);
  loadPlace.mockReset();
  play.mockReset();
  onBalanceChange.mockReset();
});
afterEach(() => {
  // Whatever happened, nothing waits any more.
  expect(vi.getTimerCount()).toBe(0);
  cleanup();
  hide(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a spin", () => {
  it("asks the server first, turns when the answer is there, and pays when the wheel stands", async () => {
    const { result, spin, phase, answers } = start();
    expect(loadPlace).toHaveBeenCalledWith("daily");
    expect(spin.mock.calls).toEqual([[REF]]);
    expect(result.current.asking).toBe(true);
    wait(5_000);
    expect(phase()).toEqual({ kind: "still" });

    await answers(spun({ sector: 6 }));
    expect(result.current.asking).toBe(false);
    expect(phase()).toEqual({ kind: "turning" });
    expect(result.current.now.turn!.ms).toBe(4_600);
    wait(4_599);
    expect(phase()).toEqual({ kind: "turning" });
    expect(onBalanceChange).not.toHaveBeenCalled();
    expect(heard()).toEqual([]);

    wait(1);
    expect(phase()).toEqual({ kind: "paid", spin: { ref: REF, stops: [{ sector: 6 }], coins: 6_000 } });
    expect(result.current.now.turn).toBeUndefined();
    expect(onBalanceChange.mock.calls).toEqual([[70_000]]);
    expect(heard()).toEqual(PAID);
  });

  it("plays all its stops: the arrows, the wheel again, 0-0 and the ring", async () => {
    const { result, phase, answers } = start();
    await answers(spun({ sector: 5 }, { sector: 0 }, { ring: 4 }));
    const seen = [phase().kind];
    for (const ms of [4_600, 1_100, 4_600, 700, 1_400]) {
      wait(ms);
      seen.push(phase().kind);
    }
    expect(seen).toEqual(["turning", "respin", "turning", "turning", "ringOpens", "ringOpens"]);
    expect(result.current.now.turn!.ring).toBe(true);
    expect(heard()).toEqual(["wheelPrize", "wheelRing"]);
    expect(onBalanceChange).not.toHaveBeenCalled();
    wait(4_200);
    expect(phase()).toMatchObject({ kind: "paid", spin: { coins: 20_500 } });
    expect(heard()).toEqual(["wheelPrize", "wheelRing", ...PAID]);
  });

  it("turns on from where the last one stood", async () => {
    const { result, answers } = start();
    await answers(spun({ sector: 6 }));
    wait(4_600);
    const { wheel } = result.current.now.angles;
    act(() => void result.current.start("wheel:20261224:2"));
    await answers(spun({ sector: 3 }));
    expect(result.current.now.turn!.from).toBe(wheel);
    act(() => result.current.skip());
  });

  it("goes to the result at once when it is skipped, and pays once", async () => {
    const { result, phase, answers } = start();
    act(() => result.current.skip());
    await answers(spun({ sector: 5 }, { sector: 0 }, { ring: 4 }));
    wait(2_000);
    const end = result.current.now.angles;
    act(() => result.current.skip());
    expect(phase()).toMatchObject({ kind: "paid", spin: { coins: 20_500 } });
    expect(result.current.now.angles).not.toEqual(end);
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
    expect(heard()).toEqual(PAID);
    act(() => result.current.skip());
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
  });

  it("turns nothing where less motion is wanted: the result is there at once, with its sounds", async () => {
    wantMotion(false);
    const { result, phase, answers } = start();
    await answers(spun({ sector: 5 }, { sector: 6 }));
    expect(phase()).toMatchObject({ kind: "paid", spin: { coins: 6_500 } });
    expect(result.current.now.turn).toBeUndefined();
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
    expect(heard()).toEqual(PAID);
  });

  it("is over without a sound when the page is hidden, before the answer or after it", async () => {
    const { phase, answers, unmount } = start();
    await answers(spun({ sector: 6 }));
    wait(1_000);
    hide(true);
    expect(phase().kind).toBe("paid");
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
    unmount();

    const again = start();
    await again.answers(spun({ sector: 6 }));
    expect(again.phase().kind).toBe("paid");
    expect(onBalanceChange).toHaveBeenCalledTimes(2);
    hide(false);
    wait(10_000);
    expect(heard()).toEqual([]);
  });

  it("stops when the window closes, and the lobby knows the coins", async () => {
    const { unmount, answers } = start();
    await answers(spun({ sector: 0 }, { ring: 4 }));
    wait(1_000);
    unmount();
    expect(onBalanceChange.mock.calls).toEqual([[70_000]]);
    wait(20_000);
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
    expect(heard()).toEqual([]);
  });

  it("tells the lobby of the coins when the answer comes after the window has closed", async () => {
    const { unmount, answers } = start();
    unmount();
    await answers(spun({ sector: 6 }));
    expect(onBalanceChange.mock.calls).toEqual([[70_000]]);
    expect(heard()).toEqual([]);
  });

  it("stands still when the server has no such spin or does not answer", async () => {
    const { result, phase, answers } = start();
    await answers({ kind: "failed" });
    expect(phase()).toEqual({ kind: "failed" });
    act(() => void result.current.start(REF));
    await answers({ kind: "gone", wheel: VIEW });
    expect(phase()).toEqual({ kind: "still" });
    expect(result.current.asking).toBe(false);
    expect(onBalanceChange).not.toHaveBeenCalled();
    expect(heard()).toEqual([]);
  });
});
