// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Rain } from "../../components/background/Rain";

afterEach(cleanup);

/** The value of `property` in a motion at a part of it, as the browser works it out: straight from one step that names it to the next. */
function valueIn(sheet: string, name: string, property: RegExp): (at: number) => number {
  const steps = [...sheet.split(`@keyframes ${name}{`)[1]!.split("}}")[0]!.matchAll(/([\d.]+)%\{([^}]*)/gu)].flatMap(([, at, says]) => {
    const value = property.exec(says!)?.[1];
    return value === undefined ? [] : [[Number(at) / 100, Number(value)] as const];
  });
  return (at) => {
    const next = Math.max(1, steps.findIndex(([when]) => when >= at));
    const [[from, a], [to, b]] = [steps[next - 1]!, steps[next]!];
    return a + ((b - a) * (at - from)) / (to - from);
  };
}

describe("the rain", () => {
  const drawn = (): { readonly sheet: string; readonly rounds: number; readonly lines: readonly (readonly [motion: string, line: number])[] } => {
    const { container } = render(<Rain screen="lobby" />);
    const lines = [...container.querySelectorAll<HTMLElement>("i:has(ellipse)")].slice(0, 2).map((ring) => [ring.style.animation.split(" ")[0]!, Number(ring.querySelector("ellipse")!.getAttribute("stroke-width"))] as const);
    const long = Number(/ ([\d.]+)s /u.exec(container.querySelector("i")!.style.animation)![1]);
    return { sheet: container.querySelector("style")!.textContent, rounds: long / 1.67, lines };
  };

  it("has a ring's line about one unit thick from the landing until it has faded, and shows nothing of it before, in each round", () => {
    const { sheet, rounds, lines } = drawn();
    const seen = lines.map(([name, line]) => {
      const [size, strength] = [valueIn(sheet, name, /scale\(([\d.]+)\)/u), valueIn(sheet, name, /opacity:([\d.]+)/u)];
      return (at: number): number => line * size(at) * strength(at);
    });
    for (const round of [0, 1, Math.round(rounds) - 1])
      for (let part = 0.002; part < 1; part += 0.004) {
        const thick = seen.reduce((all, one) => all + one((round + part) / rounds), 0);
        if (part < 0.3) expect(thick, `round ${round}, at ${part}, before the landing`).toBeLessThan(0.02);
        const grown = (part - 0.3) / 0.7;
        // A line of one unit that grows fainter: in its first moments it may be thinner, for it is a dot.
        if (grown > 0.12) expect(Math.abs(thick - (1 - grown)), `round ${round}, at ${part}`).toBeLessThan(0.3);
      }
  });

  it("has every drop land where its ring begins", () => {
    const { container } = render(<Rain screen="mp-room" />);
    const things = [...container.querySelectorAll<HTMLElement>("i")];
    const told = (thing: HTMLElement, name: string): number => Number(thing.style.getPropertyValue(name));
    expect(things).toHaveLength(240);
    for (let nth = 0; nth < things.length; nth += 3) {
      const [drop, ...ring] = things.slice(nth, nth + 3) as [HTMLElement, HTMLElement, HTMLElement];
      const above = told(drop, "--half") - 1;
      for (const picture of ring) {
        expect(told(drop, "--x") + told(drop, "--aside")).toBeCloseTo(told(picture, "--x"), 0);
        // The drop is told by its middle: with its upper end it is at the place.
        expect(told(drop, "--y") + told(drop, "--falls") - above).toBeCloseTo(told(picture, "--y"), 0);
        expect(picture.style.animation.split(" ").slice(1)).toEqual(drop.style.animation.split(" ").slice(1));
      }
    }
  });
});
