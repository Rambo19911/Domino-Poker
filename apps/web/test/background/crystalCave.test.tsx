// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CrystalCave } from "../../components/background/CrystalCave";
import type { BackgroundScreen } from "../../lib/background/motion";

const SCREENS: readonly BackgroundScreen[] = ["lobby", "mp-lobby", "sp-room", "mp-room"];
const WAYS = ["wide", "upright"] as const;
const styles = (file: string): string => readFileSync(join(import.meta.dirname, "../../styles", file), "utf8");
/** The background the stylesheet gives a screen: the first is for a wide window, the second for an upright one. */
const backgrounds = (screen: BackgroundScreen): readonly string[] => [...styles("seasons/crystal-cave.css").matchAll(new RegExp(`--bg-${screen}: url\\("([^"]+)"\\)`, "gu"))].map(([, path]) => path!);

/** A window that is turned by `turn`. */
let turn: (way: (typeof WAYS)[number]) => void;
beforeEach(() => {
  let isUpright = false;
  const heard = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === "(orientation: portrait)" && isUpright;
    },
    addEventListener: (_: string, changed: () => void) => heard.add(changed),
    removeEventListener: (_: string, changed: () => void) => heard.delete(changed)
  }));
  turn = (way) => {
    isUpright = way === "upright";
    heard.forEach((changed) => changed());
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const things = () => [...document.querySelectorAll<HTMLElement>("i")];
const pictures = (within: ParentNode = document): readonly string[] => [...within.querySelectorAll("img")].map((img) => img.getAttribute("src")!);
const floating = (): readonly string[] => things().flatMap(({ style }) => /url\("?([^")]+)/u.exec(style.backgroundImage)?.[1] ?? []);
const told = ({ style }: HTMLElement, ...names: readonly string[]): readonly number[] => names.map((name) => Number(style.getPropertyValue(`--${name}`)));
/** How a thing goes its round: the name of the motion, how long it takes and when it begins. */
const roundOf = ({ style }: HTMLElement): readonly [string, number, number] => {
  const [name = "", ...rest] = style.animation.split(" ");
  const [takes = 0, waits = 0] = rest.filter((word) => /^-?[\d.]+s$/u.test(word)).map(parseFloat);
  return [name, takes, waits];
};

describe.each(SCREENS.flatMap((screen) => WAYS.map((way) => [screen, way] as const)))("Crystal Cave, %s in a window that is %s", (screen, way) => {
  const open = (): void => {
    turn(way);
    render(<CrystalCave screen={screen} />);
  };

  it("asks for the pictures of this screen and no other", () => {
    open();
    const own = [...new Set([...pictures(), ...floating()])].map((path) => path.replace("/assets/seasons/crystal-cave/", "").replace(".avif?v=1", ""));
    if (way === "upright") return expect(own).toEqual([`${screen}-phone`]);
    expect(own.length).toBeGreaterThan(4);
    expect(own.filter((name) => name !== screen && !new RegExp(`^(?:${screen}-(?:left|right|ring|boat|near-left|near-right)|drift-[12])$`, "u").test(name))).toEqual([]);
  });

  it("lights a stone by its own picture, which lies still while the light goes through it", () => {
    open();
    const holes = [...document.querySelectorAll<HTMLElement>(".caveHole")];
    expect(holes.length).toBeGreaterThan(0);
    for (const hole of holes) {
      const back = hole.firstElementChild as HTMLElement;
      const whole = back.querySelector("img")!.parentElement!;
      const stone = hole.parentElement!.closest<HTMLElement>("i");
      // On the far picture it is that one, by the very address the stylesheet has: so it comes once.
      const [below, size] = stone === null ? [backgrounds(screen)[WAYS.indexOf(way)], way === "wide" ? [1920, 1080] : [1080, 1920]] : [pictures(stone)[0], told(stone, "wide", "high")];
      expect(pictures(back)).toEqual([below]);
      expect(told(whole, "wide", "high")).toEqual(size);
      expect(back.querySelector("img")!.style.filter).toMatch(/^brightness\([12](?:\.\d+)?\)$/u);
      const [name, takes, waits] = roundOf(hole);
      if (name === "caveGoes") {
        expect(roundOf(back)).toEqual(["caveGoesBack", takes, waits]);
        expect(["x", "y"].map((side) => told(whole, side)[0]! + told(back, side)[0]!)).toEqual([0, 0]);
      }
      else expect([name, ...told(back, "x", "y").map(Math.abs)]).toEqual(["caveBreathes", ...told(hole, "x", "y").map(Math.abs)]);
    }
  });

  it("moves no more of a picture than is ever seen of it: what moves is a layer of the graphics card, as large as it is", () => {
    open();
    for (const back of things().filter((thing) => ["caveGoesBack", "caveSlides"].includes(roundOf(thing)[0]))) {
      const hole = back.parentElement!;
      const [x, y, wide, high] = told(back, "x", "y", "wide", "high") as [number, number, number, number];
      const [across, down] = told(hole, "wide", "high") as [number, number];
      if (roundOf(back)[0] === "caveSlides") {
        const [by] = told(back, "by") as [number];
        expect([x, y, wide, high]).toEqual([-by, 0, across + 2 * by, down]);
      } else {
        const [places, whole] = [told(hole, "x0", "x1", "x2", "x3"), told(back.querySelector("img")!.parentElement!, "wide", "high") as [number, number]];
        const [left, right] = [Math.min(...places), Math.max(...places) + across];
        expect([x, x + wide]).toEqual([Math.max(0, left), Math.min(whole[0], right)]);
        const [upper, lower] = [Math.min(...told(hole, "y0", "y1", "y2", "y3")), Math.max(...told(hole, "y0", "y1", "y2", "y3")) + down];
        expect([y, y + high]).toEqual([Math.max(0, upper), Math.min(whole[1], lower)]);
      }
    }
  });

  it("is on its way from the first moment: what has not begun yet would be seen as it stands", () => {
    open();
    const rounds = things().map(roundOf).filter(([name]) => name !== "");
    expect(rounds.length).toBeGreaterThan(5);
    expect(rounds.filter(([, takes, waits]) => !(takes > 0) || waits > 0)).toEqual([]);
  });

  it("has one motion on each thing: of two on one property the graphics card takes neither", () => {
    open();
    expect(things().filter(({ style }) => style.animation.includes(","))).toEqual([]);
  });
});

it("Crystal Cave is another picture as the window is turned, and nothing of the one before stays", () => {
  render(<CrystalCave screen="lobby" />);
  expect(pictures()).toContain("/assets/seasons/crystal-cave/lobby-left.avif?v=1");
  act(() => turn("upright"));
  expect([...new Set(pictures())]).toEqual(["/assets/seasons/crystal-cave/lobby-phone.avif?v=1"]);
  act(() => turn("wide"));
  expect(pictures()).not.toContain("/assets/seasons/crystal-cave/lobby-phone.avif?v=1");
});

it("the picture in a wandering light goes back by as much as the light goes on, at every step", () => {
  const steps = (name: string) => new RegExp(`@keyframes ${name} \\{(.*?)\\n\\}`, "su").exec(styles("background-motion.css"))![1]!;
  expect(steps("caveGoes")).toContain("var(--x3) * var(--unit)");
  expect(steps("caveGoesBack").replaceAll("* -1 * var(--unit)", "* var(--unit)")).toBe(steps("caveGoes"));
  expect(steps("caveGoesBack").match(/\* -1 \*/gu)).toHaveLength(10);
});
