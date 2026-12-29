import { crestFiles, FIGURE_AT, LAUREL_AT, parseCrest, type CrestDesign, type CrestLayers, type Picture } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { castMetal, METAL, toneOf, type Metal } from "../../lib/effects/strike/metal";

/** A crest as metal: how light and where each of its four parts is, and its outline. Made here of plain squares, so that each point can be told. */

const SIDE = 64;
type Box = readonly [left: number, top: number, right: number, bottom: number];

/** A square of one grey, clear all round it; `box` in parts of the side. */
function square([left, top, right, bottom]: Box, grey: number): Picture {
  const data = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let y = 0; y < SIDE; y += 1)
    for (let x = 0; x < SIDE; x += 1)
      if (x >= left * SIDE && x < right * SIDE && y >= top * SIDE && y < bottom * SIDE) data.set([grey, grey, grey, 255], (y * SIDE + x) * 4);
  return { width: SIDE, height: SIDE, data };
}
const ALL: Box = [0, 0, 1, 1];
const FIELD: Box = [0.25, 0.125, 0.75, 0.875];

const design = parseCrest("1-2-1-1-12-1-v1")!;
/** A field, its left half with a pattern, a figure that would reach out over it, and a frame along its upper edge. */
const layers: CrestLayers<Picture> = {
  shield: { light: square(FIELD, 200), gloss: square(FIELD, 40) },
  pattern: { light: square([0, 0, 0.5, 1], 100), gloss: square([0, 0, 0.5, 1], 0) },
  figure: square(ALL, 250),
  frame: square([0.25, 0.125, 0.75, 0.25], 120),
  laurel: null
};
const cast = (what: Partial<CrestLayers<Picture>> = {}, of: CrestDesign = design): Promise<Metal | null> => castMetal({ ...layers, ...what }, of, () => false);
const NOTHING: Picture = { width: 1, height: 1, data: new Uint8ClampedArray(4) };

/** The four numbers of a point, one for each part: shield, pattern, figure, frame. */
const at = (picture: Uint8Array, x: number, y: number): readonly number[] => [...picture.subarray((Math.floor(y * SIDE) * SIDE + Math.floor(x * SIDE)) * 4)].slice(0, 4);

describe("a crest as metal", () => {
  it("knows of each part where it is", async () => {
    const { cover } = (await cast({ figure: NOTHING }))!;
    expect(at(cover, 0.3, 0.5), "left on the field").toEqual([255, 255, 0, 0]);
    expect(at(cover, 0.7, 0.5), "right on the field").toEqual([255, 0, 0, 0]);
    expect(at(cover, 0.7, 0.2), "on the frame").toEqual([255, 0, 0, 255]);
    expect(at(cover, 0.1, 0.5), "beside the crest, where the pattern's own picture goes on").toEqual([0, 0, 0, 0]);
  });

  it("has the figure in its place, and nothing of it beyond the outline", async () => {
    const { cover } = (await cast())!;
    const { x, y, side } = FIGURE_AT[design.shield];
    expect(at(cover, x, y)[METAL.figure]).toBe(255);
    expect(at(cover, 0.6, y - side / 2 - 0.012), "on the field, but over it").toEqual([255, 0, 0, 255]);
    expect(at(cover, x - side / 2 + 0.03, y)[METAL.figure], "it would reach so far").toBe(0);
  });

  it("tells light from dark in every part", async () => {
    const shining = (grey: number) => ({ frame: square(FIELD, grey), shield: { ...layers.shield, gloss: square(FIELD, grey) } });
    const [{ relief }, { relief: dark }] = [(await cast(shining(240)))!, (await cast(shining(20)))!];
    for (const part of [METAL.shield, METAL.frame]) expect(at(relief, 0.5, 0.5)[part]! - at(dark, 0.5, 0.5)[part]!, String(part)).toBeGreaterThan(80);
  });

  it("knows how high it stands, and its outline: sharp, round, and as a light around it", async () => {
    const { outline, glow, glowSide, head, foot } = (await cast({ figure: NOTHING }))!;
    expect([head, foot]).toEqual([0.125, 0.875]);
    const [round, sharp] = at(outline, 0.5, 0.5);
    expect(sharp).toBe(255);
    expect(round).toBeGreaterThan(200);
    // On the edge the round one is half, and a little outside it is still something.
    expect(at(outline, 0.24, 0.5)[1]).toBe(0);
    expect(at(outline, 0.24, 0.5)[0]).toBeGreaterThan(20);
    const lit = (x: number, y: number): number => glow[(Math.floor(y * glowSide) * glowSide + Math.floor(x * glowSide)) * 4 + 2]!;
    expect(lit(0.5, 0.5)).toBeGreaterThan(lit(0.28, 0.5));
    expect(lit(0.28, 0.5), "it reaches out of the crest").toBeGreaterThan(0);
  });

  it("stands smaller in a laurel, as the crest itself does, and the laurel is of the frame", async () => {
    const ring = square([0, 0.9, 1, 1], 200);
    const { cover, foot } = (await cast({ laurel: ring, figure: NOTHING }, { ...design, frame: "laurel" }))!;
    const { x, y, side } = LAUREL_AT;
    const inner = (at: number, middle: number): number => middle + (at - 0.5) * side;
    expect(at(cover, inner(0.3, x), inner(0.5, y))).toEqual([255, 255, 0, 0]);
    expect(at(cover, inner(0.25, x) - 0.04, inner(0.5, y)), "where it would be without one").toEqual([0, 0, 0, 0]);
    expect(at(cover, 0.5, 0.95)).toEqual([0, 0, 0, 255]);
    expect(foot).toBe(1);
  });

  it("is given up between two steps when nobody waits for it any more", async () => {
    let asked = 0;
    expect(await castMetal(layers, design, () => (asked += 1) > 1)).toBeNull();
    expect(asked).toBe(2);
  });

  it("has a field without a pattern too", async () => {
    const plain = parseCrest("1-1-1-1-12-1-v1")!;
    expect(crestFiles(plain, true).pattern).toBeNull();
    expect(at((await cast({ pattern: null, figure: NOTHING }, plain))!.cover, 0.3, 0.5)).toEqual([255, 0, 0, 0]);
  });
});

describe("the light of a team", () => {
  const brightest = (ground: CrestDesign["ground"]): number => Math.max(...toneOf({ ...design, ground }));

  it("has the colour of its field", () => {
    const [red, green, blue] = toneOf({ ...design, ground: "ruby" });
    expect(red).toBeGreaterThan(2 * Math.max(green, blue));
    expect(toneOf({ ...design, ground: "emerald" })[1]).toBeGreaterThan(0.5);
  });

  it("is seen on the walls, however dark that is", () => {
    for (const ground of ["black", "midnight", "emerald", "ivory"] as const) {
      expect(brightest(ground), ground).toBeGreaterThanOrEqual(0.7 - 1e-9);
      expect(brightest(ground), ground).toBeLessThanOrEqual(1);
    }
  });
});
