// @vitest-environment happy-dom
import type { SeasonId } from "@domino-poker/shared";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { SeasonDrift } from "../../components/season/SeasonDrift";

afterEach(cleanup);

const PICTURES = ["/snow/star.avif", "/snow/plate.avif"] as const;

function drift(season: SeasonId, amount: number, pictures?: typeof PICTURES) {
  const { container } = render(<SeasonDrift season={season} amount={amount} {...(pictures && { pictures })} />);
  return { layer: container.querySelector<HTMLElement>(".seasonDrift")!, pieces: [...container.querySelectorAll<HTMLElement>(".driftPiece")] };
}
/** What a piece says of itself to the stylesheet. */
const told = (piece: HTMLElement, name: string) => parseFloat(piece.style.getPropertyValue(`--${name}`));
const allTold = (pieces: readonly HTMLElement[], name: string) => pieces.map((piece) => told(piece, name));

describe("what falls in a season", () => {
  it.each([[0, 0], [12, 12], [24, 24], [25, 24], [500, 24]])("%i pieces asked for: %i", (amount, there) => {
    expect(drift("winter", amount).pieces).toHaveLength(there);
    cleanup();
    expect(drift("winter", amount, PICTURES).pieces).toHaveLength(there);
  });

  it("is nothing for a screen reader", () => {
    const { layer } = drift("autumn", 24, PICTURES);
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.textContent).toBe("");
  });

  it.each<[SeasonId, number, number]>([["spring", 24, 0], ["summer", 0, 24], ["autumn", 24, 0]])("without pictures, %s has %i shapes and %i points of light", (season, shapes, points) => {
    const { layer } = drift(season, 24);
    expect(layer.dataset.season).toBe(season);
    expect(layer.hasAttribute("data-plain")).toBe(true);
    expect(layer.querySelectorAll(".driftPiece > i > svg")).toHaveLength(shapes);
    expect(layer.querySelectorAll(".driftPiece > i.driftPoint:empty")).toHaveLength(points);
    // The season's own mark falls, but in spring only its petals, not whole blossoms.
    expect(layer.querySelectorAll(".seasonGlyph")).toHaveLength(season === "spring" ? 0 : shapes);
  });

  it.each([
    ["the season's own", undefined, ["/assets/seasons/winter/drift-1.avif", "/assets/seasons/winter/drift-2.avif"]],
    ["those it is given", PICTURES, PICTURES]
  ] as const)("with pictures, %s, every piece is one of the two, in turn, and nothing else", (_, given, two) => {
    const { layer, pieces } = drift("winter", 24, given);
    expect(layer.hasAttribute("data-plain")).toBe(false);
    expect(layer.querySelector("svg, .driftPoint")).toBeNull();
    const seen = pieces.map((piece) => piece.querySelector<HTMLElement>("i.driftPicture")!.style.backgroundImage.replace(/^url\("?|"?\)$/gu, ""));
    expect(seen).toEqual(Array.from({ length: 12 }, () => two).flat());
  });

  it.each([12, 24])("%i pieces come down over the whole width, and none begins close to another", (amount) => {
    const { pieces } = drift("winter", amount, PICTURES);
    const across = allTold(pieces, "x").sort((a, b) => a - b);
    expect(across[0]).toBeGreaterThanOrEqual(0);
    expect(across.at(-1)).toBeLessThanOrEqual(1);
    expect(Math.max(...[...across, 1].map((x, nth) => x - (across[nth - 1] ?? 0)))).toBeLessThan(0.15);
    // On a screen twice as wide as high, in parts of its height.
    const places = pieces.map((piece) => [2 * told(piece, "x"), told(piece, "y")] as const);
    const distances = places.flatMap(([x, y], nth) => places.slice(nth + 1).map(([otherX, otherY]) => Math.hypot(x - otherX, y - otherY)));
    expect(Math.min(...distances)).toBeGreaterThan(0.15);
  });

  it("what is near is larger, stronger and faster than all that is far", () => {
    const { pieces } = drift("winter", 24, PICTURES);
    const near = pieces.filter((_, at) => at % 4 === 0);
    const far = pieces.filter((_, at) => at % 4 !== 0);
    expect(Math.min(...allTold(near, "size"))).toBeGreaterThanOrEqual(40);
    expect(Math.max(...allTold(near, "size"))).toBeLessThanOrEqual(58);
    expect(Math.min(...allTold(far, "size"))).toBeGreaterThanOrEqual(15);
    expect(Math.max(...allTold(far, "size"))).toBeLessThanOrEqual(30);
    expect(new Set(allTold(near, "strength"))).toEqual(new Set([1]));
    expect(Math.max(...allTold(far, "strength"))).toBeLessThanOrEqual(0.85);
    expect(Math.max(...allTold(near, "falls"))).toBeLessThanOrEqual(17);
    expect(Math.min(...allTold(far, "falls"))).toBeGreaterThanOrEqual(19);
    expect(Math.max(...allTold(pieces, "falls"))).toBeLessThanOrEqual(30);
    expect(Math.max(...allTold(far, "sway"))).toBeLessThanOrEqual(46);
    expect(Math.max(...allTold(near, "sway"))).toBeGreaterThan(46);
  });

  it("a plain shape is as small as it was, up to 19 px, a leaf up to 24; the larger, the stronger and faster", () => {
    const steps = (season: SeasonId, name: string) => [...new Set(allTold(drift(season, 24).pieces, name))].sort((a, b) => a - b);
    expect(steps("summer", "size")).toEqual([8, 10.75, 13.5, 16.25, 19]);
    expect(steps("autumn", "size")).toEqual([12, 15, 18, 21, 24]);
    cleanup();
    const { pieces } = drift("spring", 24);
    const [least, most] = [pieces[0]!, pieces[4]!];
    expect([told(least, "size"), told(least, "strength"), told(least, "falls")]).toEqual([8, 0.4, 30]);
    expect([told(most, "size"), told(most, "strength"), told(most, "falls")]).toEqual([19, expect.closeTo(0.85), 16]);
  });

  it("every piece is on its way from the first moment on", () => {
    const waits = allTold(drift("winter", 24, PICTURES).pieces, "wait");
    expect(Math.max(...waits)).toBeLessThanOrEqual(0);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(-9);
  });

  it("no piece ever stands on its edge, and no two move alike", () => {
    const { pieces } = drift("spring", 24, PICTURES);
    for (const side of ["tilt-x", "tilt-y"]) {
      expect(Math.min(...allTold(pieces, side))).toBeGreaterThanOrEqual(28);
      expect(Math.max(...allTold(pieces, side))).toBeLessThanOrEqual(58);
    }
    expect(new Set(pieces.map((piece) => piece.style.cssText)).size).toBe(24);
    const ways = pieces.map((piece) => piece.style.getPropertyValue("--way"));
    expect(new Set(ways)).toEqual(new Set(["normal", "reverse"]));
  });
});

describe("its stylesheet", () => {
  const css = readFileSync(join(import.meta.dirname, "../../styles/season-drift.css"), "utf8");

  it("is told by every piece all that it asks for: with one word missing a piece hangs still", () => {
    const own = new Set([...css.matchAll(/^\s+--([\w-]+):/gmu)].map(([, name]) => name));
    const asked = [...new Set([...css.matchAll(/var\(--([\w-]+)\)/gu)].map(([, name]) => name!))].filter((name) => !own.has(name) && !/^(season|shadow)/u.test(name));
    expect(asked).toContain("falls");
    for (const pictures of [undefined, PICTURES]) {
      for (const piece of drift("autumn", 24, pictures).pieces) expect(asked.filter((name) => piece.style.getPropertyValue(`--${name}`) === "")).toEqual([]);
    }
  });

  it("moves only what the graphics card moves by itself, in every frame of the screen", () => {
    const frames = [...css.matchAll(/@keyframes \w+ \{(.*?)\n\}/gsu)].map(([, body]) => body!);
    expect(frames.length).toBeGreaterThan(0);
    const changed = frames.flatMap((body) => [...body.matchAll(/([\w-]+):/gu)].map(([, property]) => property));
    expect([...new Set(changed)].filter((property) => !["transform", "translate", "rotate", "opacity"].includes(property!))).toEqual([]);
    expect(css).not.toMatch(/steps\(|step-(start|end)/u);
    // With one end left out the page itself works out the light, 60 times a second.
    for (const body of frames) expect(body.match(/^ {2}(from|to) \{/gmu)).toEqual(["  from {", "  to {"]);
  });
});
