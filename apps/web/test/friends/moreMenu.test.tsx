// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MoreMenu } from "../../components/friends/MoreMenu";

/** The window around the button as a browser would lay it out. It scrolls only as far as a menu hangs out of it; the list in it scrolls too. */
const layout = { roomTop: 0, roomHeight: 0, buttonAt: 0, listScrolled: 0, roomScrolled: 0 };
const MENU = 100;
const BUTTON = 34;
const observers = new Set<() => void>();

const room = (): HTMLElement => screen.getByRole("dialog");
const menu = (): HTMLElement => screen.getByRole("menu");
const menuAt = (): number => Number.parseFloat(screen.queryByRole("menu")?.style.top || "0");
const scrolled = (): number => Math.min(layout.roomScrolled, Math.max(0, menuAt() + MENU - layout.roomHeight));
const buttonTop = (): number => layout.roomTop + layout.buttonAt - layout.listScrolled - scrolled();
const menuTop = (): number => layout.roomTop + menuAt() - scrolled();

function rectOf(element: Element): DOMRect {
  if (element === room()) return new DOMRect(0, layout.roomTop, 480, layout.roomHeight);
  if (element.getAttribute("role") === "menu") return new DOMRect(300, menuTop(), 160, MENU);
  return new DOMRect(426, buttonTop(), BUTTON, BUTTON);
}

beforeEach(() => {
  Object.assign(layout, { roomTop: 74, roomHeight: 510, buttonAt: 452, listScrolled: 0, roomScrolled: 0 });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return rectOf(this);
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(MENU);
  vi.stubGlobal("ResizeObserver", class {
    readonly #tell: () => void;
    constructor(tell: () => void) {
      this.#tell = tell;
    }
    observe(): void {
      observers.add(this.#tell);
    }
    disconnect(): void {
      observers.delete(this.#tell);
    }
  });
  render(
    <div role="dialog">
      <ul data-testid="list">
        <li>
          <MoreMenu label="Anna: more" items={[{ label: "Remove", onPress: vi.fn() }]} playClick={vi.fn()} />
        </li>
      </ul>
    </div>
  );
  fireEvent.click(screen.getByRole("button", { name: "Anna: more" }));
});
afterEach(() => {
  cleanup();
  observers.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the menu of three dots", () => {
  it("stays by its button when the window round it gets another size, and is open still", () => {
    expect(menuTop() + MENU + 4).toBe(buttonTop());
    // The card has loaded and is lower; the browser has scrolled to the item that has the focus.
    Object.assign(layout, { roomTop: 149, roomHeight: 360, buttonAt: 302, roomScrolled: 90 });
    // In one frame it tells of the scroll first, and of the size after that.
    fireEvent.scroll(room());
    expect(menuTop() + MENU + 4).toBe(buttonTop());
    act(() => observers.forEach((tell) => tell()));
    fireEvent.scroll(room());
    expect(menuTop() + MENU + 4).toBe(buttonTop());
  });

  it("stays by it also when the new size is told without a scroll", () => {
    Object.assign(layout, { roomTop: 60, roomHeight: 540, buttonAt: 482 });
    act(() => observers.forEach((tell) => tell()));
    expect(menuTop() + MENU + 4).toBe(buttonTop());
  });

  it("does not close for a scroll that left its button where it was", () => {
    fireEvent.scroll(screen.getByTestId("list"));
    expect(menu()).toBeTruthy();
  });

  it("closes when its button has gone from it with the list", () => {
    layout.listScrolled = 20;
    fireEvent.scroll(screen.getByTestId("list"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(observers.size).toBe(0);
  });
});
