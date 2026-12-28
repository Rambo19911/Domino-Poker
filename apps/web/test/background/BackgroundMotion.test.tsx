// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, render } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BackgroundMotion } from "../../components/background/BackgroundMotion";
import { MOTION, stretchesOf, type BackgroundScreen } from "../../lib/background/motion";
import { applyTheme, type ThemeId } from "../../lib/theme";

const css = readFileSync(join(import.meta.dirname, "../../styles/background-motion.css"), "utf8").replace(/\/\*.*?\*\//gsu, "");

/** Which properties each step of a motion names, by the name of its @keyframes. */
const motions = new Map(
  [...css.matchAll(/@keyframes (\w+) \{((?:[^{}]*\{[^{}]*\})*)/gu)].map(([, name, steps]) => [
    name!,
    new Map([...steps!.matchAll(/([\d.]+%) \{([^}]*)\}/gu)].map(([, at, body]) => [at!, [...body!.matchAll(/([\w-]+):/gu)].map(([, property]) => property!)]))
  ])
);

const SCREENS = Object.keys(MOTION) as BackgroundScreen[];
const layer = () => document.querySelector<HTMLElement>(".backgroundMotion");
const wears = (theme: ThemeId) => act(async () => applyTheme(theme));

afterEach(() => {
  cleanup();
  applyTheme("default");
  delete window.__atmosphere;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what moves on a screen's background", () => {
  it("is there in the standard look, whose picture it belongs to, and in no other", async () => {
    render(<BackgroundMotion screen="lobby" />);
    expect(layer()?.querySelectorAll("svg").length).toBeGreaterThan(40);
    for (const theme of ["rain", "winter"] as const) {
      await wears(theme);
      expect(layer(), theme).toBeNull();
    }
    await wears("default");
    expect(layer()).not.toBeNull();
  });

  it("is in the page the server sends, and the browser takes that over as it is", async () => {
    const complaints = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const place = document.createElement("div");
    place.innerHTML = renderToString(<BackgroundMotion screen="lobby" />);
    const sent = place.innerHTML;
    expect(sent).toContain("backgroundMotion");
    const root = await act(async () => hydrateRoot(place, <BackgroundMotion screen="lobby" />));
    expect(place.innerHTML).toBe(sent);
    expect(complaints).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it("moves by what the graphics card can do alone, from one end named to the other", () => {
    render(SCREENS.map((screen) => <BackgroundMotion key={screen} screen={screen} />));
    expect(document.querySelectorAll("svg[style]"), "Chrome moves no <svg> without the page's own thread").toHaveLength(0);
    const named = [...document.querySelectorAll<HTMLElement>("i")].flatMap(({ style }) => style.animationName || style.animation.split(" ")[0] || []);
    const inSheet = [...css.matchAll(/animation: (\w+) /gu)].map(([, name]) => name!);
    const used = new Set([...named, ...inSheet]);
    expect(used).toEqual(new Set(motions.keys()));
    for (const [name, steps] of motions) {
      const properties = [...new Set([...steps.values()].flat())].sort();
      expect(["transform", "opacity"], name).toEqual(expect.arrayContaining(properties));
      for (const end of ["0%", "100%"]) expect([...(steps.get(end) ?? [])].sort(), `${name} at ${end}`).toEqual(properties);
    }
  });

  it("stands still in the browser tests, unless one of them looks at what moves", () => {
    vi.stubEnv("NEXT_PUBLIC_STILL", "on");
    render(<BackgroundMotion screen="sp-room" />);
    expect(layer()?.dataset.still).toBe("");
    cleanup();
    window.__atmosphere = "on";
    render(<BackgroundMotion screen="sp-room" />);
    expect(layer()?.dataset.still).toBeUndefined();
  });
});

describe("a way along which dashes run", () => {
  it("is cut at its corners, each piece turned its own way and measured from the beginning", () => {
    expect(stretchesOf({ colour: "#fff", waits: 0, corners: [[0, 0, 0], [30, 40, 0], [30, 100, 0]] })).toEqual([
      { x: 0, y: 0, long: 50, degrees: 53.13, from: 0 },
      { x: 30, y: 40, long: 60, degrees: 90, from: 50 }
    ]);
  });

  it("is not seen under a knot", () => {
    expect(stretchesOf({ colour: "#fff", waits: 0, corners: [[0, 0, 0], [30, 40, 5], [70, 10, 0]] })).toEqual([
      { x: 0, y: 0, long: 45, degrees: 53.13, from: 0 },
      { x: 34, y: 37, long: 45, degrees: -36.87, from: 55 }
    ]);
  });
});
