// @vitest-environment happy-dom
import type { TreeCollectAnswer, TreeGrowAnswer, TreeView } from "@domino-poker/shared";
import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { AuthResult } from "../../lib/auth/authApi";
import { useTreeActions, type TreePress } from "../../lib/tree/useTreeActions";
import { holdClock, wantMotion } from "../slam/table";

const FRUIT = [
  { day: "20261222", coins: 1_000 },
  { day: "20261223", coins: 3_000 },
  { day: "20261224", coins: 3_000 }
] as const;
const BEFORE: TreeView = { step: 2, playedDays: 23, waiting: FRUIT, playedToday: true };
const PICKED: TreeView = { ...BEFORE, waiting: [] };
const GROWN: TreeView = { ...BEFORE, step: 3 };
const COLLECTED: AuthResult<TreeCollectAnswer> = { ok: true, data: { paid: FRUIT, balance: 819_450, tree: PICKED } };
const BOUGHT: AuthResult<TreeGrowAnswer> = { ok: true, data: { balance: 112_450, tree: GROWN } };
const REFUSED = { ok: false, status: 409, error: "insufficient_coins" } as const;
const STILL = { phase: "still", asking: false, motion: null, paid: null };

const loadPlace = vi.spyOn(soundEffects, "loadPlace");
const play = vi.spyOn(soundEffects, "play");
const onBalanceChange = vi.fn<(balance: number) => void>();
const heard = () => play.mock.calls.map(([name]) => name);

/** The hook, and a server that answers when the test lets it; the page knows the answer's tree at once. */
function open() {
  let answer: (reply: never) => void = () => undefined;
  const asked = () => new Promise<never>((resolve) => (answer = resolve));
  let isOpen = true;
  const collectFruit = vi.fn(asked);
  const growTree = vi.fn((_step: number) => asked());
  const { result, rerender, unmount } = renderHook(({ tree }) => useTreeActions({ tree, collectFruit, growTree, onBalanceChange }), { initialProps: { tree: BEFORE }, wrapper: StrictMode });
  return {
    collectFruit,
    growTree,
    close: () => {
      isOpen = false;
      unmount();
    },
    now: () => result.current.now,
    tree: () => result.current.tree,
    press: (...presses: readonly TreePress[]) => act(() => presses.forEach((does) => result.current.press(does))),
    answers: async (reply: AuthResult<TreeCollectAnswer | TreeGrowAnswer>) => {
      if (reply.ok && isOpen) rerender({ tree: reply.data.tree });
      await act(async () => answer(reply as never));
    }
  };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const hide = (hidden: boolean) => vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);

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

describe("collecting", () => {
  it("sends one request for two quick presses, and no other one while it is under way", async () => {
    const { press, collectFruit, growTree, now, answers } = open();
    press("collect", "collect");
    expect(now().asking).toBe(true);
    press("collect");
    press("ask");
    press("grow");
    expect(collectFruit).toHaveBeenCalledTimes(1);
    expect(growTree).not.toHaveBeenCalled();
    expect(now().phase).toBe("still");
    await answers(REFUSED);
    press("collect");
    expect(collectFruit).toHaveBeenCalledTimes(2);
  });

  it("lets the fruit fall one after another, and pays when the last one is down", async () => {
    const { press, now, tree, answers } = open();
    expect(loadPlace).toHaveBeenCalledWith("daily");
    press("collect");
    expect(heard()).toEqual([]);
    await answers(COLLECTED);
    expect(now()).toMatchObject({ ...STILL, motion: "falls" });
    expect(tree()).toEqual(BEFORE);
    expect(heard()).toEqual(["fruitPick"]);
    wait(619);
    expect(now().motion).toBe("falls");
    expect(onBalanceChange).not.toHaveBeenCalled();

    wait(1);
    expect(now()).toMatchObject({ ...STILL, paid: 7_000 });
    expect(tree()).toEqual(PICKED);
    press("ask");
    expect(onBalanceChange.mock.calls).toEqual([[819_450]]);
    expect(heard()).toEqual(["fruitPick", "coinClaim"]);
  });

  it("is over at once by another press, which asks for nothing more, and pays once", async () => {
    const { press, now, collectFruit, answers } = open();
    press("collect");
    await answers(COLLECTED);
    press("collect");
    expect(now()).toMatchObject({ ...STILL, paid: 7_000 });
    wait(5_000);
    expect(collectFruit).toHaveBeenCalledTimes(1);
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
    expect(heard()).toEqual(["fruitPick", "coinClaim"]);
  });

  it("opens the question at once when it is pressed while the fruit falls", async () => {
    const { press, now, tree, answers } = open();
    press("collect");
    await answers(COLLECTED);
    press("ask");
    expect(now()).toMatchObject({ ...STILL, phase: "asked" });
    expect(tree()).toEqual(PICKED);
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
  });

  it("moves nothing where less motion is wanted: the coins are there at once", async () => {
    wantMotion(false);
    const { press, now, answers } = open();
    press("collect");
    await answers(COLLECTED);
    expect(now()).toMatchObject({ ...STILL, paid: 7_000 });
    expect(onBalanceChange).toHaveBeenCalledTimes(1);
    expect(heard()).toEqual(["fruitPick", "coinClaim"]);
  });

  it("shows nothing when another device was first, and takes over its coins", async () => {
    const { press, now, tree, answers } = open();
    press("collect");
    await answers({ ok: true, data: { paid: [], balance: 819_450, tree: PICKED } });
    expect(now()).toMatchObject(STILL);
    expect(tree()).toEqual(PICKED);
    expect(onBalanceChange.mock.calls).toEqual([[819_450]]);
    expect(heard()).toEqual([]);
  });

  it("makes no sound while the page is hidden", async () => {
    const { press, now, answers } = open();
    press("collect");
    await answers(COLLECTED);
    play.mockReset();
    hide(true);
    wait(620);
    expect(now().paid).toBe(7_000);
    press("collect");
    await answers(COLLECTED);
    wait(620);
    expect(heard()).toEqual([]);
  });

  it("tells the lobby of the coins when the window closes, before the answer or after it", async () => {
    const first = open();
    first.press("collect");
    await first.answers(COLLECTED);
    first.close();
    expect(onBalanceChange.mock.calls).toEqual([[819_450]]);

    const second = open();
    second.press("collect");
    second.close();
    await second.answers(COLLECTED);
    expect(onBalanceChange).toHaveBeenCalledTimes(2);
    expect(heard()).toEqual(["fruitPick"]);
  });
});

describe("growing", () => {
  it("asks the player first, and nothing is sent when they do not want it", () => {
    const { press, now, growTree } = open();
    press("ask");
    expect(now()).toMatchObject({ ...STILL, phase: "asked" });
    press("no");
    expect(now()).toMatchObject(STILL);
    expect(growTree).not.toHaveBeenCalled();
  });

  it("buys the next step once, keeps the question until the answer, and then the new tree rises", async () => {
    const { press, now, tree, growTree, answers } = open();
    press("ask");
    press("grow", "grow");
    press("no");
    expect(growTree.mock.calls).toEqual([[3]]);
    expect(now()).toMatchObject({ ...STILL, phase: "asked", asking: true });
    await answers(BOUGHT);
    expect(now()).toMatchObject({ ...STILL, motion: "rises" });
    expect(tree()).toEqual(GROWN);
    expect(onBalanceChange.mock.calls).toEqual([[112_450]]);
    expect(heard()).toEqual(["treeGrow"]);
  });

  it("makes no sound in a hidden page, and tells the lobby of the coins when the window has closed", async () => {
    const { press, answers, close } = open();
    press("ask");
    press("grow");
    hide(true);
    await answers(BOUGHT);
    press("ask");
    press("grow");
    close();
    await answers(BOUGHT);
    expect(onBalanceChange).toHaveBeenCalledTimes(2);
    expect(heard()).toEqual([]);
  });
});

it.each(["collect", "grow"] as const)("says that it could not be done when the server refuses to %s, until the next press", async (does) => {
  const { press, now, tree, answers } = open();
  press(does);
  await answers(REFUSED);
  expect(now()).toMatchObject({ ...STILL, phase: "failed" });
  expect(tree()).toEqual(BEFORE);
  expect(onBalanceChange).not.toHaveBeenCalled();
  expect(heard()).toEqual([]);
  press("ask");
  expect(now().phase).toBe("asked");
});
