// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FlockText } from "../../components/FlockText";
import { assign, birdStep, inkPoints } from "../../lib/effects/flock";
import { effectsAllowed } from "../../lib/effects/motion";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.themeMotion;
});

const motion = (reduced: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: reduced }));

describe("the flock of a countdown", () => {
  it("puts a bird on every grid point with ink, and nowhere else", () => {
    // The left half of a 4 by 4 picture is inked.
    const points = inkPoints((x) => (x < 2 ? 255 : 0), 4, 4, 2);
    expect(points).toEqual([{ x: 1, y: 1 }, { x: 1, y: 3 }]);
  });

  it("keeps the birds it has, starts the missing ones from them, and gives back the rest", () => {
    const more = vi.fn((from: string | undefined) => `from ${from}`);
    expect(assign(["a", "b"], 3, more)).toEqual({ birds: ["a", "b", "from a"], spare: [] });
    expect(assign(["a", "b", "c"], 1, more)).toEqual({ birds: ["a"], spare: ["b", "c"] });
    expect(assign([], 1, more)).toEqual({ birds: ["from undefined"], spare: [] });
  });

  it("never packs birds closer than a screen can show", () => {
    expect(birdStep(64, 2)).toBeCloseTo(64 / 27);
    expect(birdStep(64, 0.36)).toBeCloseTo(2.6 / 0.36);
  });
});

describe("the text of a countdown", () => {
  it("is on the page, with no birds over it, for who asked for less motion", () => {
    motion(true);
    const { container } = render(<FlockText text="0:45" />);
    expect(container.textContent).toBe("0:45");
    expect(container.querySelector(".flockText")?.hasAttribute("data-birds")).toBe(false);
  });

  it("is on the page where a canvas cannot be drawn on", () => {
    motion(false);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const { container } = render(<FlockText text="9" />);
    expect(container.textContent).toBe("9");
    expect(container.querySelector(".flockText")?.hasAttribute("data-birds")).toBe(false);
  });
});

describe("canvas effects", () => {
  it("run unless less motion is asked for or the computer is a weak one", () => {
    motion(false);
    expect(effectsAllowed()).toBe(true);
    document.documentElement.dataset.themeMotion = "static";
    expect(effectsAllowed()).toBe(false);
    delete document.documentElement.dataset.themeMotion;
    motion(true);
    expect(effectsAllowed()).toBe(false);
  });
});
