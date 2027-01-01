// @vitest-environment happy-dom
import type { DailyRewards, WheelSpinAnswer, WheelStop, WheelView } from "@domino-poker/shared";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DailyWindow } from "../../components/daily/DailyWindow";
import { WheelFoot, WheelMoment, WheelTab } from "../../components/daily/WheelTab";
import { soundEffects } from "../../lib/audio/soundEffects";
import type { SpinReply } from "../../lib/daily/rewardsApi";
import { useDailyRewards } from "../../lib/daily/useDailyRewards";
import { en } from "../../lib/locales/en";
import { writtenPurse } from "../purse";
import { holdClock, wantMotion } from "../slam/table";

const TODAY = "20261224";
const HOUR_MS = 3_600_000;

const wheel = (earned: WheelView["earned"], used: WheelView["used"], more: Partial<WheelView> = {}): WheelView => ({
  day: TODAY,
  earned,
  used,
  next: used < earned ? `wheel:${TODAY}:${used + 1}` : null,
  goldenDays: 4,
  goldenReady: 0,
  ...more
});
const GOLDEN: Partial<WheelView> = { next: "wheel:gold:1", goldenDays: 7, goldenReady: 1 };

const answer = (ref: string, stops: readonly WheelStop[], coins: number, after: WheelView): WheelSpinAnswer => ({ spin: { ref, stops, coins }, balance: 50_000 + coins, wheel: after });

const audio = { play: vi.fn() };
vi.spyOn(soundEffects, "loadPlace").mockImplementation(() => undefined);
const sound = vi.spyOn(soundEffects, "play").mockImplementation(() => undefined);

/** The tab as the lobby holds it: the wheel is the one of the last answer. */
function Held({ start, spin, ...rest }: { readonly start: WheelView } & Omit<ComponentProps<typeof WheelTab>, "audio" | "locale" | "wheel">) {
  const [now, setNow] = useState(start);
  const ask = async (ref: string): Promise<SpinReply> => {
    const reply = await spin(ref);
    if (reply.kind === "spun") setNow(reply.answer.wheel);
    if (reply.kind === "gone") setNow(reply.wheel);
    return reply;
  };
  return <WheelTab audio={audio} locale="en" wheel={now} spin={ask} {...rest} />;
}

function renderTab(start: WheelView, spin: (ref: string) => Promise<SpinReply> = vi.fn()) {
  const { shown, tell } = writtenPurse();
  const onPlay = vi.fn();
  return { onPlay, shown, spin, ...render(<Held start={start} spin={spin} onPlay={onPlay} onBalanceChange={tell} />) };
}

const press = (name: string): void => void fireEvent.click(screen.getByRole("button", { name }));
const status = () => screen.getByRole("status").textContent;
const degrees = (transform: unknown): number => Number(/rotate\((-?[\d.]+)deg\)/.exec(String(transform))?.[1]);
const turned = (container: HTMLElement, selector: string): number => degrees(container.querySelector<HTMLElement>(selector)!.style.transform);
/** The field that is turned to the pointer: its words, by the turn of the wheel and of the field on it. A spin ends up to 0.3 fields from the middle. */
function underPointer(container: HTMLElement): readonly (string | null)[] {
  const turn = turned(container, ".wheelTurn");
  const fields = [...container.querySelectorAll<HTMLElement>(".wheelPrize")];
  const off = (field: HTMLElement): number => Math.abs((((degrees(field.style.transform) + turn + 180) % 360) + 360) % 360 - 180);
  return fields.filter((field) => off(field) <= (0.3 * 360) / fields.length + 1e-6).map((field) => field.textContent);
}
/** Whose prizes and odds are told: the best prize that has an amount, and the average. */
const told = (): readonly (string | undefined)[] => [
  within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent).find((words) => words !== "RING"),
  /([\d,]+) coins\.?$/u.exec(screen.getByText(/On average/u).textContent)?.[1]
];
const OF_WHEEL = ["6,000", "3,325"];
const OF_RING = ["50,000", "14,375"];
const isLit = (container: HTMLElement): boolean => container.querySelector(".wheelShade") !== null;

// Without motion a spin shows its result at once.
beforeEach(() => wantMotion(false));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a spin of the wheel", () => {
  it("is asked for by its name, and shows what the server drew under the pointer, the marks and the new balance", async () => {
    const spin = vi.fn().mockResolvedValue({ kind: "spun", answer: answer(`wheel:${TODAY}:1`, [{ sector: 5 }, { sector: 6 }], 6_500, wheel(2, 1)) });
    const { container, shown } = renderTab(wheel(2, 0), spin);
    expect(status()).toBe("2 spins ready");
    expect(isLit(container)).toBe(false);
    expect(screen.getByRole("img", { name: "Spins today: 2 ready, 0 used, 3 at most" })).toBeTruthy();

    press("Spin");
    await waitFor(() => expect(status()).toBe("+6,500"));
    expect(spin.mock.calls).toEqual([[`wheel:${TODAY}:1`]]);
    expect(underPointer(container)).toEqual(["6,000"]);
    expect(isLit(container)).toBe(true);
    expect(screen.getByRole("img", { name: "Spins today: 1 ready, 1 used, 3 at most" })).toBeTruthy();
    expect(shown).toEqual([50_000, 56_500]);
    expect(audio.play).toHaveBeenCalledWith("uiClick");

    press("Spin");
    expect(spin).toHaveBeenLastCalledWith(`wheel:${TODAY}:2`);
    await act(async () => undefined);
  });

  it("can not be asked for twice while the server answers", async () => {
    let reply: (value: SpinReply) => void = () => undefined;
    const spin = vi.fn(() => new Promise<SpinReply>((resolve) => (reply = resolve)));
    renderTab(wheel(2, 0), spin);
    press("Spin");
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Spin" });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(spin).toHaveBeenCalledTimes(1);
    await act(async () => reply({ kind: "failed" }));
    expect(button.disabled).toBe(false);
  });

  it("says that the server did not answer, pays nothing, and can be tried again", async () => {
    const spin = vi.fn().mockResolvedValue({ kind: "failed" });
    const { shown } = renderTab(wheel(2, 0), spin);
    press("Spin");
    await waitFor(() => expect(status()).toBe("Could not spin right now. Try again."));
    expect(shown).toEqual([]);
    press("Spin");
    await waitFor(() => expect(spin.mock.calls).toEqual([[`wheel:${TODAY}:1`], [`wheel:${TODAY}:1`]]));
  });

  it("shows what the account has now when the spin was made on another device", async () => {
    renderTab(wheel(1, 0), vi.fn().mockResolvedValue({ kind: "gone", wheel: wheel(1, 1) }));
    press("Spin");
    await waitFor(() => expect(status()).toBe("Play for a spin"));
    expect(screen.getByRole("button", { name: "Play a game" })).toBeTruthy();
  });

  it("of gold shows the ring with its own prizes and odds until it is used, then where the ring stood", async () => {
    const spin = vi.fn().mockResolvedValue({ kind: "spun", answer: answer("wheel:gold:1", [{ ring: 4 }], 20_000, wheel(3, 1, { goldenDays: 0 })) });
    const { container } = renderTab(wheel(3, 1, GOLDEN), spin);
    expect(status()).toBe("Your golden spin");
    expect(screen.getByText("Golden spin ready")).toBeTruthy();
    expect(container.querySelectorAll(".wheelPrize")).toHaveLength(8);
    expect(within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["50,000", "20,000", "3 × 10,000", "3 × 5,000"]);
    expect(screen.getByText(/win or lose/u).textContent).toContain("Slots, practice pyramids and puzzles do not count.");
    expect(screen.getByText(/On average it pays 14,375 coins/u)).toBeTruthy();
    expect(screen.queryByText(/The arrows pay/u)).toBeNull();

    press("Golden spin");
    await waitFor(() => expect(status()).toBe("+20,000"));
    expect(spin).toHaveBeenCalledWith("wheel:gold:1");
    expect(underPointer(container)).toEqual(["20,000"]);
    expect(screen.getByRole("button", { name: "Spin" })).toBeTruthy();
  });
});

describe("a wheel that turns", () => {
  interface Moving {
    readonly part: string;
    readonly frames: readonly Keyframe[];
    readonly ms: number;
  }
  /** What the browser turns now; happy-dom has no animations of its own. */
  let moving: Moving[] = [];
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const ticks = () => sound.mock.calls.filter(([name]) => name === "wheelTick").length;
  const spun = (after: WheelView, coins: number, ...stops: readonly WheelStop[]) => vi.fn().mockResolvedValue({ kind: "spun", answer: answer("ref", stops, coins, after) });
  const pressSpin = async (name = "Spin") => {
    press(name);
    await act(async () => undefined);
  };

  beforeEach(() => {
    holdClock();
    wantMotion(true);
    moving = [];
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], ms: number) {
      const one: Moving = { part: this.dataset.ring === "" ? "ring" : this.className, frames, ms };
      moving.push(one);
      return { cancel: () => void (moving = moving.filter((other) => other !== one)) };
    } as never;
  });
  afterEach(() => {
    cleanup();
    // Nothing goes on: no frame, no timer and no animation.
    expect(vi.getTimerCount()).toBe(0);
    expect(moving).toEqual([]);
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });

  it("turns with its rim to the field that was drawn, while the pegs push the pointer and are heard", async () => {
    const { container, shown } = renderTab(wheel(2, 0), spun(wheel(2, 1), 6_000, { sector: 6 }));
    wait(3_000);
    await pressSpin();
    expect(status()).toBe("1 spin ready");
    expect(moving.map(({ part, ms }) => [part, ms])).toEqual([["wheelTurn", 4_600], ["wheelRim", 4_600]]);
    const [first, last] = [moving[0]!.frames[0]!, moving[0]!.frames.at(-1)!];
    expect(degrees(first.transform)).toBe(0);
    expect(degrees(last.transform)).toBeCloseTo(turned(container, ".wheelTurn"));
    expect(turned(container, ".wheelRim")).toBe(turned(container, ".wheelTurn"));
    const way = moving[0]!.frames.map(({ transform }) => degrees(transform));
    expect(way).toEqual([...way].sort((a, b) => a - b));
    // Half of the time, and most of the way.
    expect(way[Math.floor(way.length / 2)]! / way.at(-1)!).toBeCloseTo(0.87, 1);

    const pushes = new Set<number>();
    for (let ms = 0; ms < 1_000; ms += 20) {
      wait(20);
      pushes.add(Math.round(turned(container, ".wheelPointer")));
    }
    expect(Math.min(...pushes)).toBeLessThan(-10);
    expect(Math.max(...pushes)).toBe(0);
    // About 40 pegs pass in the first second.
    expect(ticks()).toBeGreaterThan(12);
    expect(ticks()).toBeLessThan(25);
    expect(shown).toEqual([50_000]);

    wait(3_600);
    expect(status()).toBe("+6,000");
    expect(underPointer(container)).toEqual(["6,000"]);
    expect(container.querySelector<HTMLElement>(".wheelPointer")!.style.transform).toBe("");
    expect(shown).toEqual([50_000, 56_000]);
  });

  it("opens the ring over the disc at 0-0 and turns it, while the rim stays where it stood", async () => {
    const { container } = renderTab(wheel(2, 0), spun(wheel(2, 1), 20_000, { sector: 0 }, { ring: 4 }));
    await pressSpin();
    const rim = turned(container, ".wheelRim");
    wait(4_600);
    expect(isLit(container)).toBe(true);
    expect(underPointer(container)).toEqual(["RING"]);
    wait(700);
    expect(status()).toBe("The ring opens");
    expect(isLit(container)).toBe(false);
    expect([...container.querySelectorAll<HTMLElement>(".wheelTurn")].map(({ dataset }) => [dataset.leaves, dataset.opens])).toEqual([["true", undefined], [undefined, "true"]]);
    wait(1_400);
    expect(moving.map(({ part, ms }) => [part, ms])).toEqual([["ring", 4_200]]);
    expect(turned(container, ".wheelRim")).toBe(rim);
    wait(4_200);
    expect(status()).toBe("+20,000");
    expect(underPointer(container)).toEqual(["20,000"]);
    expect(turned(container, ".wheelRim")).toBe(rim);
  });

  it("tells the wheel's prizes and odds all through an ordinary spin, also when it opens the ring", async () => {
    renderTab(wheel(2, 0), spun(wheel(2, 1), 20_500, { sector: 5 }, { sector: 0 }, { ring: 4 }));
    await pressSpin();
    const seen: unknown[] = [];
    for (const [ms, words] of [[0, "1 spin ready"], [4_600, "+500 and a new spin"], [1_100, "1 spin ready"], [5_300, "The ring opens"], [1_400, "The ring opens"], [4_200, "+20,500"]] as const) {
      wait(ms);
      expect(status()).toBe(words);
      seen.push(told());
    }
    expect(seen).toEqual(seen.map(() => OF_WHEEL));
  });

  it("tells the ring's prizes and odds while a golden spin turns, and the wheel's again when it is paid", async () => {
    renderTab(wheel(3, 1, GOLDEN), spun(wheel(3, 1, { goldenDays: 0 }), 20_000, { ring: 4 }));
    expect(told()).toEqual(OF_RING);
    await pressSpin("Golden spin");
    expect(told()).toEqual(OF_RING);
    wait(4_200);
    expect(status()).toBe("+20,000");
    expect(told()).toEqual(OF_WHEEL);
  });

  it("tells the ring's prizes and odds after the ordinary spin that brought a golden one, not during it", async () => {
    renderTab(wheel(1, 0, { goldenDays: 6 }), spun(wheel(1, 1, GOLDEN), 20_500, { sector: 5 }, { sector: 0 }, { ring: 4 }));
    await pressSpin();
    for (const [ms, words] of [[0, "Play for a spin"], [4_600, "+500 and a new spin"], [6_400, "The ring opens"]] as const) {
      wait(ms);
      expect(status()).toBe(words);
      expect(told()).toEqual(OF_WHEEL);
    }
    wait(5_600);
    expect(screen.getByRole("button", { name: "Golden spin" })).toBeTruthy();
    expect(told()).toEqual(OF_RING);
  });

  it("turns the ring at once in a golden spin, and is skipped to its result", async () => {
    const { container, shown } = renderTab(wheel(3, 1, GOLDEN), spun(wheel(3, 1, { goldenDays: 0 }), 20_000, { ring: 4 }));
    await pressSpin("Golden spin");
    expect(container.querySelectorAll(".wheelPrize")).toHaveLength(8);
    expect(moving.map(({ part }) => part)).toEqual(["ring"]);
    wait(1_000);
    press("Skip");
    expect(status()).toBe("+20,000");
    expect(underPointer(container)).toEqual(["20,000"]);
    expect(shown).toEqual([50_000, 70_000]);
  });
});

describe("the wheel's tab", () => {
  it("draws the twelve fields with their amounts, and tells the prizes, the rule and the odds", () => {
    const { container } = renderTab(wheel(2, 0));
    expect([...container.querySelectorAll(".wheelPrize")].map((field) => field.textContent)).toEqual(
      ["RING", "1,000", "2,500", "1,200", "1,500", "500", "6,000", "1,000", "3,000", "1,500", "2,000", "2,000"]
    );
    expect([...container.querySelectorAll(".wheelPrize [data-tile]")].map((tile) => (tile as HTMLElement).dataset.tile)).toEqual(["0-0", "1-5", "5-5", "0-6", "1-1", "4-4", "1-6", "6-6"]);
    expect(underPointer(container)).toEqual(["RING"]);
    expect(within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent)).toEqual(
      ["RING", "6,000", "3,000", "2,500", "2,000", "2,000", "1,500", "1,500", "1,200", "1,000", "1,000", "500"]
    );
    expect(screen.getByText(/Up to 3 a day/u)).toBeTruthy();
    expect(screen.getByText(/1 in 12\. The arrows pay 500/u)).toBeTruthy();
    expect(screen.getByText(/On average a spin pays 3,325 coins/u)).toBeTruthy();
    expect(screen.getByText("3 more spin days to a golden spin")).toBeTruthy();
    expect(container.querySelectorAll(".goldenDots i[data-on]")).toHaveLength(4);
  });

  it("sets apart what stands out: the gold fields, the ring and its top prize, the coins that were won, a used spin and the button to press", () => {
    const show = (view: WheelView, phase: ComponentProps<typeof WheelMoment>["phase"]) => {
      cleanup();
      return render(<WheelMoment locale="en" wheel={view} phase={phase} asking={false} onPress={vi.fn()} />).container;
    };
    const texts = (container: HTMLElement, selector: string) => [...container.querySelectorAll(selector)].map((each) => each.textContent);
    const variant = () => screen.getByRole("button").dataset.variant;

    const still = show(wheel(2, 1), { kind: "still" });
    expect(texts(still, ".wheelPrize[data-gold]")).toEqual(["RING", "6,000"]);
    expect(texts(still, ".sceneStage[data-ring], .sideResult[data-prize]")).toEqual([]);
    expect([...still.querySelectorAll(".spinMarks > span")].map((mark) => mark.querySelector("svg") !== null)).toEqual([true, false, false]);
    expect(variant()).toBe("primary");
    show(wheel(2, 1), { kind: "turning" });
    expect(variant()).toBe("secondary");
    show(wheel(1, 1), { kind: "still" });
    expect(variant()).toBe("primary");

    const won = show(wheel(2, 1), { kind: "paid", spin: { ref: `wheel:${TODAY}:1`, stops: [{ sector: 0 }, { ring: 1 }], coins: 5_000 } });
    expect(underPointer(won)).toEqual(["5,000"]);
    expect(texts(won, "[data-ring] .wheelPrize[data-top]")).toEqual(["50,000"]);
    expect(texts(won, ".sideResult[data-prize]")).toEqual(["+5,000"]);
  });

  it("draws the tiles in the look the player has bought", () => {
    const { container } = render(<WheelMoment locale="en" wheel={wheel(2, 0)} look={{ material: "mat.walnut" }} phase={{ kind: "still" }} asking={false} onPress={vi.fn()} />);
    const tiles = [...container.querySelectorAll<HTMLElement>("[data-tile]")];
    expect(tiles).toHaveLength(16);
    expect(new Set(tiles.map((tile) => tile.dataset.mat))).toEqual(new Set(["walnut"]));
  });

  it("leads to the games when there is no spin", () => {
    const { onPlay, spin } = renderTab(wheel(0, 0));
    press("Play a game");
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(spin).not.toHaveBeenCalled();
  });

  it("has nothing to press when the day's spins are used", () => {
    renderTab(wheel(3, 3));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Come back tomorrow" }).disabled).toBe(true);
  });

  it("opens in the window as the part that is asked for, with its clock at the end", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    const foot = (late: boolean) => <WheelFoot locale="en" late={late} endsAt={1_000_000 + 2 * HOUR_MS} />;
    const windowWith = (late: boolean) => (
      <DailyWindow
        audio={audio}
        labels={en}
        locale="en"
        tabs={[{ id: "tasks", waits: false, body: null }, { id: "wheel", waits: true, body: <p>the wheel</p>, foot: foot(late) }]}
        startAt="wheel"
        onClose={vi.fn()}
      />
    );
    const { rerender } = render(windowWith(false));
    expect(screen.getByRole("tabpanel", { name: "Wheel" }).textContent).toBe("the wheel");
    expect(screen.getByText("New spins in 02:00:00")).toBeTruthy();
    rerender(windowWith(true));
    expect(screen.getByText("Yesterday's spins: use them in 02:00:00")).toBeTruthy();
  });
});

describe("useDailyRewards", () => {
  const NOW = Date.UTC(2026, 11, 24, 12);
  const getToken = () => "tok";
  const rewards = (view: WheelView, secondsUntilReset = 12 * 3600): DailyRewards => ({ serverDay: TODAY, secondsUntilReset, wheel: view });
  const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const says = (body: unknown, status = 200): Promise<Response> => Promise.resolve(Response.json(body, { status }));
  const settled = () => act(() => vi.advanceTimersByTimeAsync(0));

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    asked.mockReset();
    vi.stubGlobal("fetch", asked);
  });

  const hook = (enabled = true) =>
    renderHook(({ on, signal }: { on: boolean; signal: number }) => useDailyRewards(getToken, on, signal), { initialProps: { on: enabled, signal: 0 } });

  it("reads for an account when it comes and after a game, never for a guest, and forgets when it leaves", async () => {
    const guest = hook(false);
    await settled();
    expect(asked).not.toHaveBeenCalled();
    guest.unmount();

    asked.mockImplementation(() => says(rewards(wheel(0, 0))));
    const { result, rerender } = hook();
    await settled();
    expect(asked.mock.calls[0]).toEqual([expect.stringMatching(/\/daily\/rewards$/u), expect.objectContaining({ method: "GET", headers: expect.objectContaining({ authorization: "Bearer tok" }) })]);
    expect(result.current.rewards?.wheel.earned).toBe(0);
    expect(result.current.endsAt).toBe(NOW + 12 * HOUR_MS);

    asked.mockImplementation(() => says(rewards(wheel(1, 0))));
    rerender({ on: true, signal: 1 });
    await settled();
    expect(result.current.rewards?.wheel.earned).toBe(1);
    expect(asked).toHaveBeenCalledTimes(2);

    rerender({ on: false, signal: 1 });
    expect(result.current.rewards).toBeNull();
  });

  it("reads again at midnight and after the hour of grace, and every half minute while the server is silent", async () => {
    asked.mockImplementation(() => says(rewards(wheel(3, 1))));
    const { result } = hook();
    await settled();
    asked.mockImplementation(() => says({ error: "internal_error" }, 500));
    await act(() => vi.advanceTimersByTimeAsync(12 * HOUR_MS - 1));
    expect(asked).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(asked).toHaveBeenCalledTimes(2);
    expect(result.current.rewards?.wheel.used).toBe(1);

    asked.mockImplementation(() => says({ ...rewards(wheel(3, 1, { next: `wheel:${TODAY}:2` }), 24 * 3600 - 30), serverDay: "20261225" }));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(asked).toHaveBeenCalledTimes(3);
    expect(result.current.endsAt).toBe(NOW + 13 * HOUR_MS);

    asked.mockImplementation(() => says({ ...rewards(wheel(0, 0, { day: "20261225" }), 23 * 3600), serverDay: "20261225" }));
    await act(() => vi.advanceTimersByTimeAsync(HOUR_MS - 30_000));
    expect(asked).toHaveBeenCalledTimes(4);
    expect(result.current.rewards?.wheel.next).toBeNull();
    expect(result.current.endsAt).toBe(NOW + 36 * HOUR_MS);
  });

  it("makes a spin and shows the wheel after it, whatever a read from before the spin says later", async () => {
    asked.mockImplementation(() => says(rewards(wheel(2, 0))));
    const { result, rerender } = hook();
    await settled();
    let slow: (value: Response) => void = () => undefined;
    asked.mockImplementationOnce(() => new Promise((resolve) => (slow = resolve)));
    rerender({ on: true, signal: 1 });

    const spun = answer(`wheel:${TODAY}:1`, [{ sector: 6 }], 6_000, wheel(2, 1));
    asked.mockImplementation(() => says(spun));
    let reply: SpinReply | undefined;
    await act(async () => void (reply = await result.current.spin(`wheel:${TODAY}:1`)));
    expect(reply).toEqual({ kind: "spun", answer: spun });
    expect(asked).toHaveBeenLastCalledWith(expect.stringMatching(/\/daily\/wheel\/spin$/u), expect.objectContaining({ method: "POST", body: JSON.stringify({ ref: `wheel:${TODAY}:1` }) }));
    slow(Response.json(rewards(wheel(2, 0))));
    await settled();
    expect(result.current.rewards?.wheel).toEqual(wheel(2, 1));
    expect(result.current.endsAt).toBe(NOW + 12 * HOUR_MS);
  });

  it("takes over the wheel of a refusal, and keeps what it has when nothing came", async () => {
    asked.mockImplementation(() => says(rewards(wheel(1, 0))));
    const { result } = hook();
    await settled();
    const replies: SpinReply[] = [];
    const spin = () => act(async () => void replies.push(await result.current.spin(`wheel:${TODAY}:1`)));

    asked.mockImplementation(() => Promise.reject(new TypeError("no network")));
    await spin();
    expect(result.current.rewards?.wheel).toEqual(wheel(1, 0));
    asked.mockImplementation(() => says({ error: "no_spin", wheel: wheel(1, 1) }, 409));
    await spin();
    expect(result.current.rewards?.wheel).toEqual(wheel(1, 1));
    expect(replies).toEqual([{ kind: "failed" }, { kind: "gone", wheel: wheel(1, 1) }]);
  });
});
