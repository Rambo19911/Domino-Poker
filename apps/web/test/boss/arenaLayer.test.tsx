// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useTopBarReserve } from "../../components/boss/arenaLayer";

/** The lobby's top bar: each of its things with where it begins, or null when it is not drawn. */
function topBar(...things: readonly (readonly [tag: "div" | "button", left: number | null])[]): HTMLElement {
  const bar = document.createElement("header");
  bar.className = "lobbyTopBar";
  bar.append(...things.map(([tag, left]) => thing(tag, left)));
  document.body.append(bar);
  return bar;
}

function thing(tag: "div" | "button", left: number | null): HTMLElement {
  const made = document.createElement(tag);
  // What is not drawn is at 0, as a browser says it.
  made.getBoundingClientRect = () => new DOMRect(left ?? 0, 0, left === null ? 0 : 48, 48);
  return made;
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("the room a layer leaves for the lobby's top bar", () => {
  it("begins at the first button", () => {
    topBar(["button", 900], ["button", 960]);
    expect(renderHook(() => useTopBarReserve()).result.current).toBe(window.innerWidth - 900);
  });

  it("is the same while a reward waits, which a layer hides", () => {
    topBar(["div", null], ["button", 900], ["button", 960]);
    expect(renderHook(() => useTopBarReserve()).result.current).toBe(window.innerWidth - 900);
  });

  it("grows with a button that comes later", async () => {
    const bar = topBar(["button", 900]);
    const { result } = renderHook(() => useTopBarReserve());
    await act(async () => bar.prepend(thing("button", 840)));
    expect(result.current).toBe(window.innerWidth - 840);
  });

  it("is nothing beside a bar without buttons", () => {
    topBar();
    expect(renderHook(() => useTopBarReserve()).result.current).toBe(0);
  });
});
