import { readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import sharp from "sharp";
import { expect, it } from "vitest";

import { STAGES } from "../../lib/puzzles/layout";

const DIR = fileURLToPath(new URL("../../public/assets/puzzles/", import.meta.url));

/** What each picture is drawn at, in pixels of the stage, and how heavy it may be. */
const PICTURES = { stage: { ...STAGES.wide, maxKB: 110 }, "stage-tall": { ...STAGES.tall, maxKB: 110 }, column: { w: 102, h: 714, maxKB: 110 } } as const;

it("are those the code names, each with the picture of its lacquer, and no others", () => {
  expect(readdirSync(DIR).sort()).toEqual(Object.keys(PICTURES).flatMap((name) => [`${name}.avif`, `${name}-lacquer.avif`]).sort());
});

it.each(Object.entries(PICTURES))("%s has the shape of its place, twice as many pixels, and is light", async (name, { w, h, maxKB }) => {
  for (const [file, limit] of [[name, maxKB], [`${name}-lacquer`, 10]] as const) {
    const { width, height } = await sharp(`${DIR}${file}.avif`).metadata();
    // Within a pixel of the stage: what stands on the platform has to stand on the one in the picture.
    expect(Math.abs((height! * w) / width! - h)).toBeLessThan(1.5);
    if (file === name) expect(width).toBeGreaterThanOrEqual(w * 2);
    expect(statSync(`${DIR}${file}.avif`).size).toBeLessThanOrEqual(limit * 1024);
  }
});
