// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clockText, Countdown } from "../../components/cup/Countdown";
import { Avatar, hueOf, initialsOf } from "../../components/ui/Avatar";
import { nextIndex, Tabs } from "../../components/ui/Tabs";
import { countdownClock } from "../../lib/text/format";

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

describe("Avatar", () => {
  it("takes initials from the letters and digits of a name", () => {
    expect(initialsOf("Marta")).toBe("MA");
    expect(initialsOf("domino_wolf")).toBe("DO");
    expect(initialsOf("ž-Ēriks")).toBe("ŽĒ");
    expect(initialsOf("7")).toBe("7");
    expect(initialsOf("__")).toBe("");
  });

  it("gives the same name the same hue, inside the circle of hues", () => {
    expect(hueOf("Marta")).toBe(hueOf("Marta"));
    expect(hueOf("Marta")).not.toBe(hueOf("Girts"));
    for (const name of ["", "a", "Marta", "domino_wolf", "Ž".repeat(40)]) {
      expect(hueOf(name)).toBeGreaterThanOrEqual(0);
      expect(hueOf(name)).toBeLessThan(360);
    }
  });

  it("shows the picture, and the initials once the picture fails to load", () => {
    const { container } = render(<Avatar name="Marta" src="/avatars/a.webp" />);
    const picture = container.querySelector("img");
    expect(picture?.getAttribute("src")).toBe("/avatars/a.webp");
    fireEvent.error(picture as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("MA");
  });

  it("shows a plain figure for a guest, and is hidden from assistive technology", () => {
    const { container } = render(<Avatar name={null} />);
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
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
