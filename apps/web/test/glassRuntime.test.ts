// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startLiquidGlass } from "../lib/glass/liquidGlass";
import { DEFAULT_GLASS_SETTINGS, saveGlassSettings } from "../lib/glass/settings";

/** The lens at work on a page with one window: what it watches and measures, and when. */

const ON = { ...DEFAULT_GLASS_SETTINGS, enabled: true };
const OFF = DEFAULT_GLASS_SETTINGS;
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 5));
const lens = () => document.documentElement.dataset.glassFx;
const filterOf = (one: string) => document.querySelector<HTMLElement>(one)!.style.getPropertyValue("--lg-filter");

let stop: () => void = () => undefined;
let watchers = 0;
let measured: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  watchers = 0;
  document.body.innerHTML = '<section class="glass"><i class="glass inner"></i></section>';
  Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { brands: [{ brand: "Chromium" }] } });
  vi.spyOn(CSS, "supports").mockReturnValue(true);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(40);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
  measured = vi.spyOn(window, "getComputedStyle");
  for (const name of ["MutationObserver", "ResizeObserver"] as const) {
    const Real = window[name] as unknown as new (told: () => void) => object;
    vi.stubGlobal(name, class extends Real {
      constructor(told: () => void) {
        super(told);
        watchers += 1;
      }
    });
  }
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "userAgentData");
});

describe("the lens", () => {
  it("does nothing while glass is off: it watches nothing, measures nothing and draws nothing", async () => {
    stop = startLiquidGlass();
    document.body.insertAdjacentHTML("beforeend", '<section class="glass"></section>');
    await nextTask();
    expect([watchers, measured.mock.calls.length, document.querySelectorAll("svg").length, lens()]).toEqual([0, 0, 0, undefined]);
  });

  it("starts when glass is turned on, and leaves nothing behind when it is turned off", async () => {
    stop = startLiquidGlass();
    saveGlassSettings(ON);
    await nextTask();
    expect(lens()).toBe("lens");
    expect(filterOf("section")).toMatch(/^url\(/u);

    saveGlassSettings(OFF);
    await nextTask();
    expect([filterOf("section"), document.querySelectorAll("svg").length, lens()]).toEqual(["", 0, undefined]);
    measured.mockClear();
    document.body.insertAdjacentHTML("beforeend", '<section class="glass"></section>');
    await nextTask();
    expect(measured).not.toHaveBeenCalled();
  });

  it("leaves alone a window inside a window, which is solid", async () => {
    saveGlassSettings(ON);
    stop = startLiquidGlass();
    await nextTask();
    expect(filterOf("section")).not.toBe("");
    expect(filterOf(".inner")).toBe("");
  });
});
