import { readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { SEASON_LOOKS } from "@domino-poker/shared";
// The server's dependency (avatars), borrowed: an AVIF tells nothing of its rims without being decoded.
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { OBJECTS, ROW, seenOf, TILES, type ObjectName } from "../../lib/decor/places";

const ROOT = fileURLToPath(new URL("../../public/assets/decor/", import.meta.url));
const DIR = `${ROOT}base/`;
const OBJECT_NAMES = Object.keys(OBJECTS) as ObjectName[];
const TILE_NAMES = TILES.map((_, index) => `drift-${index}`);

interface Picture {
  readonly width: number;
  readonly height: number;
  /** The strongest pixel on the outermost line, 0 to 255. */
  readonly rim: number;
  /** The same on each side by itself. */
  readonly rims: Readonly<Record<"left" | "top" | "right" | "bottom", number>>;
  /** Left, top, right and bottom of what the eye sees, as parts of the picture. */
  readonly seen: readonly [number, number, number, number];
}

/** Fainter than this nobody sees it. */
const FAINT = 20;

async function read(name: string, folder = DIR): Promise<Picture> {
  const { data, info } = await sharp(`${folder}${name}.avif`).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  let [left, top, right, bottom] = [width, height, 0, 0];
  const rims = { left: 0, top: 0, right: 0, bottom: 0 };
  data.forEach((alpha, index) => {
    const x = index % width;
    const y = Math.floor(index / width);
    if (x === 0) rims.left = Math.max(rims.left, alpha);
    if (y === 0) rims.top = Math.max(rims.top, alpha);
    if (x === width - 1) rims.right = Math.max(rims.right, alpha);
    if (y === height - 1) rims.bottom = Math.max(rims.bottom, alpha);
    if (alpha <= FAINT) return;
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  });
  return { width, height, rim: Math.max(...Object.values(rims)), rims, seen: [left / width, top / height, right / width, bottom / height] };
}

const sizeOf = (name: string): readonly [number, number] => (name === "monolith" ? [640, 853] : name.startsWith("drift-") ? [300, 300] : [1200, 675]);
const maxKB = (name: string): number => (name === "monolith" ? 90 : name.startsWith("drift-") ? 18 : 110);

describe("the pictures of the decor", () => {
  it("are those the code names, each with the picture of its lacquer, and no others", () => {
    const named = [...OBJECT_NAMES, ...TILE_NAMES].flatMap((name) => [`${name}.avif`, `${name}-lacquer.avif`]);
    expect(readdirSync(DIR).sort()).toEqual(named.sort());
  });

  it.each([...OBJECT_NAMES, ...TILE_NAMES])("%s ends inside itself and holds its size", async (name) => {
    const [picture, lacquer] = await Promise.all([read(name), read(`${name}-lacquer`)]);
    const [width, height] = sizeOf(name);
    expect(picture).toMatchObject({ width, height, rim: 0 });
    expect(lacquer).toMatchObject({ width: Math.floor(width / 2), height: Math.floor(height / 2) });
    expect(lacquer.rim).toBeLessThan(FAINT);
    expect(statSync(`${DIR}${name}.avif`).size).toBeLessThanOrEqual(maxKB(name) * 1024);
    expect(statSync(`${DIR}${name}-lacquer.avif`).size).toBeLessThanOrEqual(10 * 1024);
  });

  it.each(OBJECT_NAMES)("%s is seen where the code says", async (name) => {
    const { width, height, seen } = await read(name);
    expect(OBJECTS[name].ratio).toBeCloseTo(height / width, 3);
    seen.forEach((edge, side) => expect(OBJECTS[name].seen[side]).toBeCloseTo(edge, 2));
  });

  it("the row of loose tiles is seen where the code says", async () => {
    const tiles = await Promise.all(TILES.map(async ([left, top, size], index) => {
      const { seen } = await read(`drift-${index}`);
      return { left: left + seen[0] * size, top: top + seen[1] * size, right: left + seen[2] * size, bottom: top + seen[3] * size };
    }));
    const row = { x: 0, y: 0, width: 1, height: ROW.ratio };
    const told = seenOf({ ...row, kind: "tiles", anchor: [0, 0], opacity: 1, full: 1 }, row);
    expect(told.x).toBeCloseTo(Math.min(...tiles.map(({ left }) => left)), 2);
    expect(told.y).toBeCloseTo(Math.min(...tiles.map(({ top }) => top)), 2);
    expect(told.x + told.width).toBeCloseTo(Math.max(...tiles.map(({ right }) => right)), 2);
    expect(told.y + told.height).toBeCloseTo(Math.max(...tiles.map(({ bottom }) => bottom)), 2);
  });
});

/** How much further than the standard one a season's picture may be seen, in parts of the picture: what hangs on it, an icicle or a leaf. */
const FURTHER = 0.09;
/** Twigs in blossom reach out of spring's falling row on three sides; its tiles stand where the standard ones do, and nothing of it is cut off. */
const FURTHER_STILL: Readonly<Record<string, number>> = { "spring/chain": 0.11 };

describe.each(SEASON_LOOKS)("the pictures of the decor in the look of %s", (season) => {
  const folder = `${ROOT}${season}/`;
  const weight = (name: string): number => statSync(`${folder}${name}.avif`).size / 1024;

  it("are the same as without a season, in its own colours and so without a lacquer, and two for the corners", () => {
    expect(readdirSync(folder).sort()).toEqual([...OBJECT_NAMES, ...TILE_NAMES, "bottom", "top"].map((name) => `${name}.avif`).sort());
  });

  it.each([...OBJECT_NAMES, ...TILE_NAMES])("%s ends inside itself, holds its size, and is seen where the one without a season is", async (name) => {
    const [width, height] = sizeOf(name);
    const [picture, base] = await Promise.all([read(name, folder), read(name)]);
    expect(picture).toMatchObject({ width, height });
    expect(picture.rim).toBeLessThan(FAINT);
    // An outline may be a little slimmer too.
    picture.seen.forEach((edge, side) => expect(Math.abs(edge - base.seen[side]!), `side ${side}`).toBeLessThan(FURTHER_STILL[`${season}/${name}`] ?? FURTHER));
    expect(weight(name)).toBeLessThanOrEqual(maxKB(name));
  });

  it("the two for the corners are cut only where they lie on the edge of a screen", async () => {
    const [bottom, top] = await Promise.all([read("bottom", folder), read("top", folder)]);
    for (const picture of [bottom, top]) expect(picture.width).toBe(900);
    // One lies in the lower corner on the left, the other hangs in from the upper right.
    expect(Math.max(bottom.rims.top, bottom.rims.right)).toBeLessThan(FAINT);
    expect(Math.max(top.rims.bottom, top.rims.left)).toBeLessThan(FAINT);
    expect(bottom.rims.left).toBeGreaterThan(200);
    for (const name of ["bottom", "top"]) expect(weight(name)).toBeLessThanOrEqual(90);
  });
});
