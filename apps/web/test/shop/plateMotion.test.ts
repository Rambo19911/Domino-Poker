import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Four players can wear a plate that moves for a whole match. What the page has to draw anew in every frame takes the time
// of a weak computer from the game: with Aurora at a table its thread was full. The graphics card moves only these two.
const FREE = new Set(["opacity", "transform", "animation-timing-function"]);

const css = readFileSync(join(import.meta.dirname, "../../styles/avatar-badge.css"), "utf8").replaceAll(/\/\*.*?\*\//gsu, "");
const motions = [...css.matchAll(/@keyframes\s+(plate[\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)/gu)].map(([, name, steps]) => ({
  name: name!,
  moved: [...steps!.matchAll(/([\w-]+)\s*:/gu)].map(([, property]) => property!)
}));

describe("the nameplates", () => {
  it("has one that moves", () => {
    expect(motions).not.toEqual([]);
    expect(css).toMatch(/\[data-plate="aurora"\]::before[^}]*animation: plateAuroraMiddle 9s/u);
  });

  it("are moved by the graphics card alone", () => {
    expect(motions.filter(({ moved }) => moved.some((property) => !FREE.has(property)))).toEqual([]);
  });
});
