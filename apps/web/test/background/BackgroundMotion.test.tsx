// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, render } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BackgroundMotion } from "../../components/background/BackgroundMotion";
import { MOTION, stretchesOf, type BackgroundScreen } from "../../lib/background/motion";
import { applyTheme, THEME_IDS, type ThemeId } from "../../lib/theme";

const css = readFileSync(join(import.meta.dirname, "../../styles/background-motion.css"), "utf8").replace(/\/\*.*?\*\//gsu, "");

/** Which properties each step of a motion changes, by the name of its @keyframes. */
const motionsIn = (sheet: string) =>
  [...sheet.matchAll(/@keyframes (\w+) ?\{((?:[^{}]*\{[^{}]*\})*)/gu)].map(
    ([, name, steps]) => [name!, new Map([...steps!.matchAll(/([\d.]+%) ?\{([^}]*)\}/gu)].map(([, at, body]) => [at!, [...body!.matchAll(/([\w-]+):/gu)].map(([, property]) => property!).filter((property) => property !== "animation-timing-function")]))] as const
  );

const SCREENS = Object.keys(MOTION) as BackgroundScreen[];
/** How many things move on each screen of a look. A look that is not here has nothing that moves. */
const THINGS: Readonly<Partial<Record<ThemeId, Readonly<Record<BackgroundScreen, number>>>>> = {
  default: { lobby: 47, "mp-lobby": 47, "sp-room": 11, "mp-room": 12 },
  bubbles: { lobby: 35, "mp-lobby": 35, "sp-room": 35, "mp-room": 35 },
  confetti: { lobby: 50, "mp-lobby": 50, "sp-room": 50, "mp-room": 50 },
  "crystal-cave": { lobby: 46, "mp-lobby": 43, "sp-room": 30, "mp-room": 36 },
  luminous: { lobby: 10, "mp-lobby": 10, "sp-room": 10, "mp-room": 10 },
  "pop-out": { lobby: 120, "mp-lobby": 120, "sp-room": 120, "mp-room": 120 },
  rain: { lobby: 240, "mp-lobby": 240, "sp-room": 240, "mp-room": 240 },
  twilight: { lobby: 3, "mp-lobby": 3, "sp-room": 3, "mp-room": 3 }
};
const layers = () => [...document.querySelectorAll<HTMLElement>(".backgroundMotion")];
const layer = () => layers()[0];
const wears = (theme: ThemeId) => act(async () => applyTheme(theme));

afterEach(() => {
  cleanup();
  applyTheme("default");
  delete window.__atmosphere;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what moves on a screen's background", () => {
  it("goes with the look, from each to the next and back: one layer, that look's own with all its things, or none", async () => {
    for (const screen of SCREENS) {
      render(<BackgroundMotion screen={screen} />);
      for (const look of THEME_IDS.flatMap((id): ThemeId[] => [id, "default"])) {
        await wears(look);
        const things = THINGS[look]?.[screen];
        expect(layers().map(({ dataset }) => dataset.look), `${look}, ${screen}`).toEqual(things === undefined ? [] : [look]);
        if (things !== undefined) expect(layer()!.querySelectorAll("i"), `${look}, ${screen}`).toHaveLength(things);
      }
      cleanup();
    }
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
    const named: string[] = [];
    const motions = new Map(motionsIn(css));
    for (const look of Object.keys(THINGS) as ThemeId[]) {
      applyTheme(look);
      render(SCREENS.map((screen) => <BackgroundMotion key={screen} screen={screen} />));
      named.push(...[...document.querySelectorAll<HTMLElement>("i")].flatMap(({ style }) => style.animationName || style.animation.split(" ")[0] || []));
      for (const sheet of document.querySelectorAll("style")) for (const [name, steps] of motionsIn(sheet.textContent)) motions.set(name, steps);
      cleanup();
    }
    render(<BackgroundMotion screen="lobby" />);
    expect(document.querySelectorAll("svg[style]"), "Chrome moves no <svg> without the page's own thread").toHaveLength(0);
    const inSheet = [...css.matchAll(/animation: (\w+) /gu)].map(([, name]) => name!);
    const used = new Set([...named, ...inSheet]);
    expect([...motions.keys()]).toEqual(expect.arrayContaining([...used]));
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
