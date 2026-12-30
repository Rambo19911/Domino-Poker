// @vitest-environment happy-dom
import type { DailyRewards, TreeCollectAnswer, TreeGrowAnswer, TreeView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DailyWindow } from "../../components/daily/DailyWindow";
import { LiveTreeTab, TreeFoot, TreeTab } from "../../components/daily/TreeTab";
import { useDailyRewards } from "../../lib/daily/useDailyRewards";
import { en } from "../../lib/locales/en";
import type { TreePhase } from "../../lib/tree/treeView";
import { purseOf } from "../purse";

const HOUR_MS = 3_600_000;

const tree = (step: TreeView["step"], playedDays: number, waiting: readonly number[] = []): TreeView => ({
  step,
  playedDays,
  waiting: waiting.map((coins, nth) => ({ day: `2026122${nth + 2}`, coins })),
  playedToday: false
});

function renderTab(view: TreeView, { balance = 0, phase }: { readonly balance?: number; readonly phase?: TreePhase } = {}) {
  const onPress = vi.fn();
  const { container } = render(<TreeTab locale="en" tree={view} balance={balance} phase={phase} onPress={onPress} />);
  const hanging = [...container.querySelectorAll<HTMLElement>(".treeFruit")];
  return { onPress, container, hanging };
}

const button = (name: string): HTMLButtonElement => screen.getByText<HTMLButtonElement>(name, { selector: "button" });
const press = (name: string): void => void fireEvent.click(button(name));
const drawn = (container: HTMLElement): (string | null)[] => [...container.querySelectorAll(".treeBox > img")].map((picture) => picture.getAttribute("src"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the tree on its scene", () => {
  it("is an acorn before it is planted, and then the picture of its step", () => {
    expect(drawn(renderTab(tree(0, 3)).container)).toEqual(["/assets/daily/tree/acorn.webp"]);
    cleanup();
    expect(drawn(renderTab(tree(4, 50)).container)).toEqual(["/assets/daily/tree/step-4.webp"]);
  });

  it.each([
    { waiting: [], left: [] },
    { waiting: [3_000], left: ["53%"] },
    { waiting: [1_000, 3_000], left: ["17%", "84%"] },
    { waiting: [1_000, 1_000, 3_000], left: ["17%", "53%", "84%"] }
  ])("bears $waiting.length fruit in $left, the oldest at the left, each with its own worth", ({ waiting, left }) => {
    const { hanging } = renderTab(tree(2, 23, waiting));
    expect(hanging.map(({ style }) => style.left)).toEqual(left);
    expect(hanging.map(({ textContent }) => textContent)).toEqual(waiting.map((coins) => coins.toLocaleString("en")));
  });

  it("collects all of it by any fruit, as the button does", () => {
    const { hanging, onPress } = renderTab(tree(2, 23, [1_000, 3_000]));
    expect(screen.getAllByRole("button", { name: "Collect 4,000" })).toHaveLength(3);
    hanging.forEach((fruit) => fireEvent.click(fruit));
    press("Collect 4,000");
    expect(onPress.mock.calls).toEqual([["collect"], ["collect"], ["collect"]]);
  });
});

describe("what stands behind the tree and under it", () => {
  /** A window that is wide enough for decor, or is not, and lays its regions out at once. */
  const inWindow = (hasRoom: boolean): void => {
    vi.stubGlobal("matchMedia", () => ({ matches: hasRoom, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("ResizeObserver", class {
      constructor(private readonly told: (entries: readonly unknown[]) => void) {}
      observe = () => this.told([{ contentRect: { width: 540, height: 540 } }]);
      disconnect = () => undefined;
    });
  };
  const STEPS = [0, 1, 2, 3, 4, 5] as const;
  const atEach = (seen: (container: HTMLElement) => unknown): unknown[] =>
    STEPS.map((step) => {
      cleanup();
      return seen(renderTab(tree(step, 90)).container);
    });

  it("is a pedestal for the acorn, the seedling and the sapling; the large trees have a base of their own", () => {
    inWindow(true);
    expect(atEach((container) => container.querySelectorAll('.sceneStage img[src$="/plinth.avif"]').length)).toEqual([1, 1, 1, 0, 0, 0]);
  });

  it("is, behind a sapling that grows into a large tree, the pedestal it stood on: that fades, and holds nothing", () => {
    inWindow(true);
    const tab = (step: TreeView["step"], motion: "rises" | null) => <TreeTab locale="en" tree={tree(step, 90)} balance={0} motion={motion} onPress={vi.fn()} />;
    const { container, rerender } = render(tab(2, null));
    const pedestal = () => container.querySelector<HTMLElement>('.sceneStage [data-kind="object"]');
    const lift = () => container.querySelector<HTMLElement>(".sceneStage")!.style.getPropertyValue("--pedestal");
    const [stoodOn, lifted] = [pedestal(), lift()];
    rerender(tab(3, "rises"));
    expect([stoodOn === pedestal(), pedestal()!.style.opacity]).toEqual([true, "0"]);
    expect([lifted, lift()]).toEqual(["78px", "0px"]);
    rerender(tab(3, null));
    expect(pedestal()).toBeNull();
  });

  it("is the tree that will grow, until there is none to come", () => {
    inWindow(true);
    expect(atEach((container) => container.querySelector<HTMLElement>('[data-kind="ghostTree"]')!.style.opacity)).toEqual(["0.85", "0.85", "0.85", "0.85", "0.85", "0"]);
  });

  it("is nothing in a window without the room", () => {
    inWindow(false);
    expect(atEach((container) => container.querySelectorAll(".decor").length)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe("the words and buttons of the tree", () => {
  it("offer the next step after the fruit, and first when there is none", () => {
    const { onPress } = renderTab(tree(2, 23, [3_000]), { balance: 700_000 });
    expect([button("Collect 3,000"), button("Grow it for 700,000")].map(({ dataset }) => dataset.variant)).toEqual(["primary", "secondary"]);
    press("Grow it for 700,000");
    expect(onPress.mock.calls).toEqual([["ask"]]);
    cleanup();
    renderTab(tree(2, 23), { balance: 700_000 });
    expect(button("Grow it for 700,000").dataset.variant).toBe("primary");
    expect(screen.getByText("No fruit now. Finish a game today and one grows.")).toBeTruthy();
  });

  it("can not be pressed for a step while days or coins are missing", () => {
    renderTab(tree(3, 23), { balance: 5_000_000 });
    expect(button("22 more played days to grow").disabled).toBe(true);
    cleanup();
    renderTab(tree(0, 0), { balance: 5_000 });
    expect(button("5,000 of 100,000 coins").disabled).toBe(true);
    expect(button("5,000 of 100,000 coins").dataset.variant).toBe("secondary");
  });

  it("tell all five steps, and mark the next one for a phone, which shows no other", () => {
    renderTab(tree(3, 23));
    const steps = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(steps.map(({ dataset }) => dataset.state)).toEqual(["grown", "grown", "now", "next", "later"]);
    expect(steps[3]!.textContent).toBe("Crown Treeneeds 45 days1,400,00010,000 a played daypays back in 350 played days");
  });

  it("ask before a step is bought, in the place of the steps", () => {
    vi.useFakeTimers();
    const { onPress } = renderTab(tree(3, 45, [6_000]), { balance: 1_400_000, phase: "asked" });
    expect(screen.getByText(/^Grow it into a Crown Tree for 1,400,000 coins\?/u)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getAllByRole("button").map((each) => each.textContent)).toEqual(["6,000", "Collect 6,000", "Not now", "Grow"]);
    vi.advanceTimersByTime(400);
    press("Not now");
    press("Grow");
    expect(onPress.mock.calls).toEqual([["no"], ["grow"]]);
  });

  it("do not buy a step by a double tap: the question takes no answer in the moment it opens", () => {
    vi.useFakeTimers();
    const onPress = vi.fn();
    const tab = (phase: TreePhase) => <TreeTab locale="en" tree={tree(2, 23)} balance={700_000} phase={phase} onPress={onPress} />;
    const { rerender } = render(tab("still"));
    for (let opened = 1; opened <= 2; opened++) {
      vi.advanceTimersByTime(5_000);
      press("Grow it for 700,000");
      rerender(tab("asked"));
      vi.advanceTimersByTime(399);
      press("Grow");
      press("Not now");
      expect(onPress.mock.calls).toEqual(Array.from({ length: opened }, () => ["ask"]));
      rerender(tab("still"));
    }
  });

  it("bring the question into view as it opens, and then leave the window where the player has scrolled it", () => {
    const seen = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    const tab = (phase: TreePhase, balance = 700_000) => <TreeTab locale="en" tree={tree(2, 23)} balance={balance} phase={phase} onPress={vi.fn()} />;
    const { rerender, container } = render(tab("still"));
    expect(seen).not.toHaveBeenCalled();
    rerender(tab("asked"));
    rerender(tab("asked", 700_001));
    expect(seen.mock.calls).toEqual([[{ block: "nearest" }]]);
    expect(seen.mock.contexts).toEqual([container.querySelector(".treeAsk")]);
    seen.mockRestore();
  });

  it("wait for the server on the button that was pressed", () => {
    const waits = (phase: TreePhase) => {
      cleanup();
      render(<TreeTab locale="en" tree={tree(2, 23, [3_000])} balance={700_000} phase={phase} asking onPress={vi.fn()} />);
      return screen.getAllByRole("button", { busy: true }).map(({ textContent }) => textContent);
    };
    expect(waits("still")).toEqual(["Collect 3,000"]);
    expect(waits("asked")).toEqual(["Grow"]);
  });

  it("do not ask any more when the step can not be bought", () => {
    renderTab(tree(3, 45), { balance: 1_399_999, phase: "asked" });
    expect(screen.queryByText(/^Grow it into/u)).toBeNull();
    expect(screen.getByRole("list")).toBeTruthy();
  });

  it("say that the server did not answer, with the same buttons", () => {
    renderTab(tree(2, 23, [3_000]), { balance: 700_000, phase: "failed" });
    expect(screen.getByRole("status").textContent).toBe("Could not do that right now. Try again.");
    expect(button("Collect 3,000").disabled || button("Grow it for 700,000").disabled).toBe(false);
  });

  it("have no step to offer when the tree is fully grown", () => {
    renderTab(tree(5, 214), { balance: 9_000_000 });
    expect(screen.getByText("Your tree is fully grown.")).toBeTruthy();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("stand in the window with the time to the new day under them", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const foot = <TreeFoot locale="en" resetAt={1_000_000 + 2 * HOUR_MS} />;
    render(<DailyWindow audio={{ play: vi.fn() }} labels={en} locale="en" tabs={[{ id: "tasks", waits: false, body: null }, { id: "tree", waits: true, body: <p>the tree</p>, foot }]} onClose={vi.fn()} />);
    expect(screen.getByRole("tabpanel", { name: "Tree" }).textContent).toBe("the tree");
    expect(screen.getByText("A new day in 02:00:00")).toBeTruthy();
  });
});

describe("the tree at play", () => {
  const settled = () => act(() => vi.advanceTimersByTimeAsync(0));
  const words = () => screen.getByRole("status").textContent;
  /** The tab with a server that does at once what is asked; `coins` and the tree are then known to the page. */
  function play(first: TreeView) {
    const audio = { play: vi.fn() };
    function Page() {
      const [view, setView] = useState(first);
      const [coins, setCoins] = useState(700_000);
      return (
        <LiveTreeTab
          audio={audio}
          locale="en"
          tree={view}
          balance={coins}
          collectFruit={async () => {
            const after = { ...view, waiting: [], playedToday: true };
            setView(after);
            return { ok: true, data: { paid: view.waiting, balance: coins + 4_000, tree: after } };
          }}
          growTree={async (step) => {
            const after = { ...view, step: step as TreeView["step"] };
            setView(after);
            return { ok: true, data: { balance: 0, tree: after } };
          }}
          onBalanceChange={purseOf(setCoins)}
        />
      );
    }
    return { audio, ...render(<Page />) };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });

  it("lets the fruit fall, each a little after the one before, and then says what it was worth", async () => {
    const { container, audio } = play(tree(2, 20, [1_000, 3_000]));
    const fruit = () => [...container.querySelectorAll<HTMLElement>(".treeFruit")];
    fireEvent.click(fruit()[1]!);
    await settled();
    expect(audio.play.mock.calls).toEqual([["uiClick"]]);
    expect(container.querySelector<HTMLElement>(".treeBox")!.dataset.motion).toBe("falls");
    expect(fruit().map(({ style }) => style.animationDelay)).toEqual(["0ms", "110ms"]);
    expect(words()).toBe("Sapling");
    act(() => vi.advanceTimersByTime(510));
    expect(fruit()).toEqual([]);
    expect(words()).toBe("+4,000");
    expect(screen.getByText("Collected today. The next fruit grows on your next played day.")).toBeTruthy();
  });

  it("grows when the question is answered, and the new tree rises", async () => {
    const { container } = play(tree(2, 21));
    press("Grow it for 700,000");
    act(() => vi.advanceTimersByTime(400));
    press("Grow");
    expect([button("Grow"), button("Not now")].map(({ disabled }) => disabled)).toEqual([true, true]);
    await settled();
    expect(drawn(container)).toEqual(["/assets/daily/tree/step-3.webp"]);
    expect(container.querySelector<HTMLElement>(".treeBox")!.dataset.motion).toBe("rises");
    expect(words()).toBe("Coin Tree");
    expect(screen.queryByText("Not now")).toBeNull();
  });
});

describe("the tree of useDailyRewards", () => {
  const NOW = Date.UTC(2026, 11, 24, 12);
  const rewards = (view: TreeView): DailyRewards => ({
    serverDay: "20261224",
    secondsUntilReset: 12 * 3600,
    wheel: { day: "20261224", earned: 1, used: 0, next: "wheel:20261224:1", goldenDays: 0, goldenReady: 0 },
    tree: view
  });
  const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const says = (body: unknown, status = 200): void => void asked.mockImplementation(() => Promise.resolve(Response.json(body, { status })));
  const settled = () => act(() => vi.advanceTimersByTimeAsync(0));
  const read = async () => {
    const getToken = () => "tok";
    const { result } = renderHook(() => useDailyRewards(getToken, true));
    await settled();
    return result;
  };

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    asked.mockReset();
    vi.stubGlobal("fetch", asked);
  });

  it("collects and grows, shows the tree of the answer and leaves the wheel as it is", async () => {
    says(rewards(tree(1, 7, [1_000])));
    const result = await read();
    expect(result.current.resetAt).toBe(NOW + 12 * HOUR_MS);

    const collected: TreeCollectAnswer = { paid: [{ day: "20261222", coins: 1_000 }], balance: 301_000, tree: tree(1, 7) };
    says(collected);
    expect(await act(() => result.current.collectFruit())).toEqual({ ok: true, data: collected });
    expect(asked).toHaveBeenLastCalledWith(expect.stringMatching(/\/daily\/tree\/collect$/u), expect.objectContaining({ method: "POST", headers: expect.objectContaining({ authorization: "Bearer tok" }) }));
    expect(result.current.rewards).toEqual(rewards(tree(1, 7)));

    const grown: TreeGrowAnswer = { balance: 1_000, tree: tree(2, 7) };
    says(grown);
    expect(await act(() => result.current.growTree(2))).toEqual({ ok: true, data: grown });
    expect(asked).toHaveBeenLastCalledWith(expect.stringMatching(/\/daily\/tree\/grow$/u), expect.objectContaining({ method: "POST", body: JSON.stringify({ step: 2 }) }));
    expect(result.current.rewards).toEqual(rewards(tree(2, 7)));
  });

  it("keeps the tree when the server refuses or is silent", async () => {
    says(rewards(tree(1, 7, [1_000])));
    const result = await read();
    says({ error: "insufficient_coins" }, 409);
    expect(await act(() => result.current.growTree(2))).toMatchObject({ ok: false, error: "insufficient_coins" });
    asked.mockImplementation(() => Promise.reject(new TypeError("no network")));
    expect(await act(() => result.current.collectFruit())).toMatchObject({ ok: false, error: "network_error" });
    expect(result.current.rewards?.tree).toEqual(tree(1, 7, [1_000]));
  });

  it.each([
    { does: "spin", act: (known: ReturnType<typeof useDailyRewards>) => known.spin("wheel:20261224:1"), used: 1, waiting: [1_000] },
    { does: "collection", act: (known: ReturnType<typeof useDailyRewards>) => known.collectFruit(), used: 0, waiting: [] },
    { does: "spin and a collection", act: async (known: ReturnType<typeof useDailyRewards>) => [await known.spin("wheel:20261224:1"), await known.collectFruit()], used: 1, waiting: [] }
  ] as const)("takes over from a question asked before a $does only what it did not change", async ({ act: does, used, waiting }) => {
    const day = (wheel: Partial<DailyRewards["wheel"]>, view: TreeView): DailyRewards => ({ ...rewards(view), wheel: { ...rewards(view).wheel, ...wheel } });
    says(rewards(tree(1, 7)));
    const result = await read();
    let slow: (value: Response) => void = () => undefined;
    asked.mockImplementationOnce(() => new Promise((resolve) => (slow = resolve)));
    void result.current.refresh();
    const after = day({ earned: 2, used }, tree(1, 8, waiting));
    says({ balance: 0, wheel: after.wheel, tree: after.tree });
    await act(async () => void (await does(result.current)));
    slow(Response.json(day({ earned: 2, used: 0 }, tree(1, 8, [1_000]))));
    await settled();
    expect(result.current.rewards).toEqual(after);

    says(rewards(tree(1, 9)));
    await act(() => result.current.refresh());
    expect(result.current.rewards).toEqual(rewards(tree(1, 9)));
  });

  it("asks nothing for a guest", async () => {
    const getToken = () => undefined;
    const { result } = renderHook(() => useDailyRewards(getToken, false));
    expect(await act(() => result.current.collectFruit())).toMatchObject({ ok: false });
    expect(result.current.resetAt).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });
});
