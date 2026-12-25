// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clockText, Countdown } from "../../components/Countdown";
import { CupAvatar, CupPlayerAvatar } from "../../components/cup/CupPlayerAvatar";
import { CupStatusBar } from "../../components/cup/CupStatusBar";
import { cupTexts } from "../../lib/cup/texts";
import { LoadoutContext } from "../../lib/store/LoadoutContext";
import type { YouBar } from "../../lib/cup/youBar";
import { nextIndex, Tabs } from "../../components/ui/Tabs";
import { countdownClock } from "../../lib/text/format";
import { keyOf } from "../publicKey";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Countdown: the time left, drawn again only when the shown second changes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });

  const now = (): number => Date.now() + 5_000;

  it("counts by the clock it is given and ticks exactly at each new second", () => {
    const draws = vi.fn((clock: string) => clock);
    render(<Countdown until={1_000_000 + 5_000 + 2_400} now={now}>{(parts) => draws(countdownClock(parts))}</Countdown>);
    expect(draws).toHaveBeenLastCalledWith("0:03");

    act(() => void vi.advanceTimersByTime(399));
    expect(draws).toHaveBeenLastCalledWith("0:03");
    act(() => void vi.advanceTimersByTime(1));
    expect(draws).toHaveBeenLastCalledWith("0:02");
    act(() => void vi.advanceTimersByTime(999));
    expect(draws).toHaveBeenLastCalledWith("0:02");
    act(() => void vi.advanceTimersByTime(1));
    expect(draws).toHaveBeenLastCalledWith("0:01");
  });

  it("stops at zero and never shows less", () => {
    const draws = vi.fn((clock: string) => clock);
    render(<Countdown until={1_000_000 + 5_000 + 1_000} now={now}>{(parts) => draws(countdownClock(parts))}</Countdown>);
    act(() => void vi.advanceTimersByTime(1_000));
    expect(draws).toHaveBeenLastCalledWith("0:00");
    const drawn = draws.mock.calls.length;
    act(() => void vi.advanceTimersByTime(60_000));
    expect(draws).toHaveBeenLastCalledWith("0:00");
    expect(draws.mock.calls.length).toBe(drawn);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("follows a new instant and leaves no timer behind", () => {
    const view = render(<Countdown until={1_000_000 + 5_000 + 10_000} now={now}>{countdownClock}</Countdown>);
    expect(view.container.textContent).toBe("0:10");
    view.rerender(<Countdown until={1_000_000 + 5_000 + 70_000} now={now}>{countdownClock}</Countdown>);
    expect(view.container.textContent).toBe("1:10");
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("writes the days before the clock only when there are any", () => {
    const days = (count: number): string => `${count}d`;
    expect(clockText({ days: 3, hours: 4, minutes: 12, seconds: 9 }, days)).toBe("3d 04:12:09");
    expect(clockText({ days: 0, hours: 4, minutes: 12, seconds: 9 }, days)).toBe("04:12:09");
    expect(clockText({ days: 0, hours: 0, minutes: 14, seconds: 32 }, days)).toBe("14:32");
  });
});

describe("a person's picture in the cup, as every other game draws it", () => {
  const srcOf = (container: HTMLElement): string | null | undefined => container.querySelector("img")?.getAttribute("src");

  it("draws the picture the account chose, the default one too: no initials, no empty circle", () => {
    const preset = render(<CupPlayerAvatar player={{ u: keyOf("u1"), n: "Marta", a: "avatar-07" }} size={22} />);
    expect(srcOf(preset.container)).toBe("/assets/avatars/avatar-07.svg");
    expect(preset.container.textContent).toBe("");
    cleanup();
    const first = render(<CupPlayerAvatar player={{ u: keyOf("u2"), n: "Girts", a: "avatar-01" }} size={22} />);
    expect(srcOf(first.container)).toBe("/assets/avatars/avatar-01.svg");
    expect(first.container.textContent).toBe("");
  });

  it("draws an uploaded picture from the server, at its version", () => {
    const { container } = render(<CupPlayerAvatar player={{ u: keyOf("u1"), n: "Marta", a: "custom:u1:42" }} size={34} />);
    expect(srcOf(container)).toMatch(/\/auth\/avatar\/u1\?v=42&s=96$/u);
  });

  it("keeps its size, loads late in a long list, rings the viewer's own, and is hidden from assistive technology", () => {
    const { container } = render(<CupAvatar src="/assets/avatars/avatar-03.svg" size={34} own />);
    const picture = container.querySelector("img")!;
    expect([picture.getAttribute("width"), picture.getAttribute("height"), picture.getAttribute("loading")]).toEqual(["34", "34", "lazy"]);
    expect(picture.getAttribute("aria-hidden")).toBe("true");
    expect(picture.getAttribute("alt")).toBe("");
    expect(picture.hasAttribute("data-own")).toBe(true);
  });
});

describe("the you-bar's short word, for a phone", () => {
  const base = { tone: "good", title: "You're checked in", line: "The draw is at 10:00.", countdown: null, fact: null, action: null } as const;
  const draw = (bar: YouBar, problem: string | null = null) =>
    render(
      <CupStatusBar
        bar={bar}
        viewer={{ name: "Marta", avatarSrc: "/assets/avatars/avatar-09.svg" }}
        t={cupTexts("en")}
        now={() => 0}
        pending={null}
        problem={problem}
        onAction={vi.fn()}
      />
    ).container;

  it("is drawn beside the picture, while the whole words stay for assistive technology", () => {
    const container = draw({ ...base, short: "Checked in" });
    const word = container.querySelector(".cupYouShort");
    expect(word?.textContent).toBe("Checked in");
    expect(word?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("You're checked inThe draw is at 10:00.");
  });

  it("is not drawn where the bar has none", () => {
    expect(draw({ ...base, short: null }).querySelector(".cupYouShort")).toBeNull();
  });

  it("leaves a problem in words, read out at once", () => {
    draw({ ...base, short: "Checked in" }, "Check-in has closed: the cup has started.");
    expect(screen.getByRole("alert").textContent).toBe("Check-in has closed: the cup has started.");
  });
});

describe("the you-bar's picture", () => {
  const bar = { tone: "good", title: "You're in", line: "Heats, table 3", short: null, countdown: null, fact: null, action: null } as const;
  const draw = (viewer: { name: string; avatarSrc: string } | null) =>
    render(<CupStatusBar bar={bar} viewer={viewer} t={cupTexts("en")} now={() => 0} pending={null} problem={null} onAction={vi.fn()} />).container;

  it("rings it in the colour of the frame the viewer wears, and then not in the accent too", () => {
    const { container } = render(
      <LoadoutContext.Provider value={{ frame: "frame.gold-casino" }}>
        <CupStatusBar bar={bar} viewer={{ name: "Marta", avatarSrc: "/me.svg" }} t={cupTexts("en")} now={() => 0} pending={null} problem={null} onAction={vi.fn()} />
      </LoadoutContext.Provider>
    );
    const picture = container.querySelector<HTMLElement>(".cupAvatar")!;
    expect(picture.style.borderColor).toBe("#e5b949");
    expect(picture.hasAttribute("data-own")).toBe(false);
  });

  it("draws the signed-in viewer's own picture, ringed", () => {
    const picture = draw({ name: "Marta", avatarSrc: "/assets/avatars/avatar-09.svg" }).querySelector("img.cupAvatar");
    expect(picture?.getAttribute("src")).toBe("/assets/avatars/avatar-09.svg");
    expect(picture?.hasAttribute("data-own")).toBe(true);
  });

  it("draws no picture at all for a guest", () => {
    expect(draw(null).querySelector("img, svg")).toBeNull();
  });
});

describe("Tabs", () => {
  const tabs = [
    { id: "one", label: "One" },
    { id: "two", label: "Two" },
    { id: "three", label: "Three" }
  ] as const;

  it("moves with the arrows, wrapping at both ends, and jumps with Home and End", () => {
    expect(nextIndex("ArrowRight", 0, 3)).toBe(1);
    expect(nextIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextIndex("ArrowLeft", 2, 3)).toBe(1);
    expect(nextIndex("Home", 2, 3)).toBe(0);
    expect(nextIndex("End", 0, 3)).toBe(2);
    expect(nextIndex("Enter", 1, 3)).toBeNull();
  });

  it("has one tab stop, names its panel, and selects on click and on the keyboard", () => {
    const onSelect = vi.fn();
    render(<Tabs base="t" label="Pages" tabs={tabs} selected="two" onSelect={onSelect} />);
    const list = screen.getByRole("tablist", { name: "Pages" });
    const all = screen.getAllByRole("tab");
    expect(all.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    expect(all.map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);
    expect(all[1]?.getAttribute("aria-controls")).toBe("t-panel-two");
    expect(all[1]?.id).toBe("t-tab-two");

    fireEvent.click(all[0] as HTMLElement);
    expect(onSelect).toHaveBeenLastCalledWith("one");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenLastCalledWith("three");
    expect(document.activeElement).toBe(all[2]);
    fireEvent.keyDown(list, { key: "Home" });
    expect(onSelect).toHaveBeenLastCalledWith("one");
    onSelect.mockClear();
    fireEvent.keyDown(list, { key: "a" });
    expect(onSelect).not.toHaveBeenCalled();
  });
});
