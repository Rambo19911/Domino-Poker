// @vitest-environment happy-dom
import type { SeasonId } from "@domino-poker/shared";
import { act, cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Atmosphere } from "../../components/season/Atmosphere";
import { PHONE_PORTRAIT_QUERY } from "../../lib/mobileStage";
import { seasonsShown } from "../../lib/season/shown";
import { applyTheme } from "../../lib/theme";

const LESS_MOTION = "(prefers-reduced-motion: reduce)";
/** What is true of the device, and who listens to what. */
const device = new Set<string>();
const heard: (readonly [query: string, listener: () => void])[] = [];
/** How long the screen takes for a picture (ms). */
let pictureTakes = 16;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2027, 3, 10) });
  vi.stubEnv("NEXT_PUBLIC_STILL", "on");
  window.__atmosphere = "on";
  window.__seasons = ["winter", "spring"];
  device.clear();
  heard.length = 0;
  pictureTakes = 16;
  // happy-dom holds what an observer of the page calls by this alone: once memory is cleared, it hears nothing more.
  vi.stubGlobal("WeakRef", class<T> {
    constructor(private readonly held: T) {}
    deref = () => this.held;
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return device.has(query);
    },
    addEventListener: (_: string, listener: () => void) => heard.push([query, listener]),
    removeEventListener: (_: string, listener: () => void) => void heard.splice(heard.findIndex((one) => one[0] === query && one[1] === listener), 1)
  }));
  vi.stubGlobal("requestAnimationFrame", (draw: FrameRequestCallback) => window.setTimeout(() => draw(performance.now()), pictureTakes));
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => window.clearTimeout(frame));
});
afterEach(() => {
  cleanup();
  applyTheme("default");
  delete document.documentElement.dataset.themeMotion;
  delete document.documentElement.dataset.drift;
  delete window.__atmosphere;
  delete window.__seasons;
  localStorage.clear();
  seasonsShown.set(true);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What falls on the page: how much of which season. */
const falls = () => [...document.querySelectorAll<HTMLElement>(".seasonDrift")].map((drift) => `${drift.childElementCount} ${drift.dataset.season}`);
/** Observers of the page tell what they saw a moment later. */
const changed = (change: () => void) => act(async () => change());
const deviceBecomes = (query: string, is: boolean) =>
  changed(() => {
    if (is) device.add(query);
    else device.delete(query);
    for (const [of, listener] of heard) if (of === query) listener();
  });
const pageHides = (hidden: boolean) =>
  changed(() => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
    document.dispatchEvent(new Event("visibilitychange"));
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("the atmosphere of a screen", () => {
  it("is 12 pieces of the season it is, and 24 with a season's look worn", async () => {
    render(<Atmosphere place="lobby" />);
    expect(falls()).toEqual(["12 spring"]);
    await changed(() => applyTheme("winter"));
    expect(falls()).toEqual(["24 winter"]);
    await changed(() => applyTheme("rain"));
    expect(falls()).toEqual([]);
  });

  it("at a table falls only with a season's look, and says that it is a table", async () => {
    render(<Atmosphere place="table" />);
    expect(falls()).toEqual([]);
    await changed(() => applyTheme("winter"));
    expect(falls()).toEqual(["12 winter"]);
    expect(document.querySelector<HTMLElement>(".atmosphere")!.dataset.place).toBe("table");
  });

  it("goes by the window as it turns into a phone's and back", async () => {
    applyTheme("winter");
    device.add(PHONE_PORTRAIT_QUERY);
    render(<><Atmosphere place="lobby" /><Atmosphere place="table" /></>);
    expect(falls()).toEqual(["12 winter"]);
    await deviceBecomes(PHONE_PORTRAIT_QUERY, false);
    expect(falls()).toEqual(["24 winter", "12 winter"]);
  });

  it("is not there before its season is ready", () => {
    window.__seasons = ["winter"] satisfies readonly SeasonId[];
    render(<Atmosphere place="lobby" />);
    expect(document.body.textContent).toBe("");
    expect(document.querySelector(".atmosphere")).toBeNull();
  });

  it("is nothing to a screen reader, and not in the page that the server sends", () => {
    expect(renderToString(<Atmosphere place="lobby" />)).toBe("");
    render(<Atmosphere place="lobby" />);
    expect(document.querySelector(".atmosphere")!.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("nothing falls", () => {
  it("with the player's switch off", async () => {
    render(<Atmosphere place="lobby" />);
    await changed(() => seasonsShown.set(false));
    expect(falls()).toEqual([]);
    expect(localStorage.getItem("domino-poker-seasons")).toBe("off");
    await changed(() => seasonsShown.set(true));
    expect(falls()).toEqual(["12 spring"]);
  });

  it("while less motion is asked for", async () => {
    device.add(LESS_MOTION);
    render(<Atmosphere place="lobby" />);
    expect(falls()).toEqual([]);
    await deviceBecomes(LESS_MOTION, false);
    expect(falls()).toEqual(["12 spring"]);
    await deviceBecomes(LESS_MOTION, true);
    expect(falls()).toEqual([]);
  });

  it("on a computer that is spared, also from a moment on", async () => {
    render(<Atmosphere place="lobby" />);
    await changed(() => void (document.documentElement.dataset.themeMotion = "static"));
    expect(falls()).toEqual([]);
  });

  it("in the browser tests, but for one that asks to see it", () => {
    delete window.__atmosphere;
    render(<Atmosphere place="lobby" />);
    expect(falls()).toEqual([]);
  });

  it("while the page is hidden", async () => {
    render(<Atmosphere place="lobby" />);
    await pageHides(true);
    expect(falls()).toEqual([]);
    await pageHides(false);
    expect(falls()).toEqual(["12 spring"]);
  });
});

describe("on a computer that is too weak for it", () => {
  it("it goes after 3.5 s with less than 40 pictures a second, until the page is loaded again, and takes nothing else along", async () => {
    pictureTakes = 26;
    const { unmount } = render(<Atmosphere place="lobby" />);
    await wait(3400);
    expect(falls()).toEqual(["12 spring"]);
    await wait(200);
    expect(falls()).toEqual([]);
    unmount();
    pictureTakes = 16;
    render(<Atmosphere place="lobby" />);
    expect(falls()).toEqual([]);
    // That one would stop the slams, the victories and the lens of the glass too.
    expect(document.documentElement.dataset.themeMotion).toBeUndefined();
  });

  it("with 40 or more it stays, and is not looked at any longer", async () => {
    pictureTakes = 25;
    render(<Atmosphere place="lobby" />);
    await wait(3600);
    expect(vi.getTimerCount()).toBe(0);
    pictureTakes = 500;
    await wait(10_000);
    expect(falls()).toEqual(["12 spring"]);
  });

  it("what came before its first two seconds were over does not count: the screen is still being built", async () => {
    pictureTakes = 900;
    render(<Atmosphere place="lobby" />);
    await wait(1900);
    pictureTakes = 16;
    await wait(5000);
    expect(falls()).toEqual(["12 spring"]);
  });

  it("a hidden page, which draws nothing, says nothing of the computer: it is looked at anew", async () => {
    render(<Atmosphere place="lobby" />);
    await wait(2500);
    await pageHides(true);
    expect(vi.getTimerCount()).toBe(0);
    await wait(60_000);
    await pageHides(false);
    expect(falls()).toEqual(["12 spring"]);
    await wait(3600);
    expect(falls()).toEqual(["12 spring"]);
    await pageHides(true);
    pictureTakes = 100;
    await pageHides(false);
    await wait(4000);
    expect(falls()).toEqual([]);
  });

  it("a screen that is left leaves nothing behind", async () => {
    const calls = (name: "addEventListener" | "removeEventListener") => vi.spyOn(document, name).mock.calls;
    const pageHeard = [calls("addEventListener"), calls("removeEventListener")] as const;
    const watched = [vi.spyOn(MutationObserver.prototype, "observe").mock.calls, vi.spyOn(MutationObserver.prototype, "disconnect").mock.calls] as const;
    /** What is still waited for, listened to and watched. */
    const left = () => [vi.getTimerCount(), heard.length, ...[pageHeard.map((all) => all.filter(([event]) => event === "visibilitychange")), watched].map(([begun, ended]) => begun!.length - ended!.length)];
    for (const after of [1000, 2500]) {
      const { unmount } = render(<Atmosphere place="lobby" />);
      await wait(after);
      expect(left().every((count) => count > 0)).toBe(true);
      unmount();
      expect(left()).toEqual([0, 0, 0, 0]);
    }
  });
});
