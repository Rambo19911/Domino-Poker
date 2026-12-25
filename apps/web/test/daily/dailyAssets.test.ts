import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { TREE_PICTURES, treePicture } from "../../lib/tree/treeArt";

const dirOf = (name: string): string => fileURLToPath(new URL(`../../public/assets/daily/${name}`, import.meta.url));

interface Picture {
  readonly file: string;
  /** 1 KB = 1024 bytes. */
  readonly maxKB: number;
  readonly size: readonly [width: number, height: number];
}

const PICTURES: Readonly<Record<"wheel" | "tree", readonly Picture[]>> = {
  wheel: [
    { file: "chest.webp", maxKB: 20, size: [218, 239] },
    { file: "disc.webp", maxKB: 90, size: [768, 768] },
    { file: "hub.webp", maxKB: 20, size: [240, 240] },
    { file: "pointer.webp", maxKB: 20, size: [132, 220] },
    { file: "respin.webp", maxKB: 30, size: [249, 249] },
    { file: "rim.webp", maxKB: 70, size: [768, 768] },
    { file: "ring.webp", maxKB: 80, size: [512, 512] }
  ],
  tree: [
    { file: "acorn.webp", maxKB: 20, size: [173, 236] },
    { file: "fruit.webp", maxKB: 10, size: [115, 144] },
    { file: "step-1.webp", maxKB: 40, size: [362, 380] },
    { file: "step-2.webp", maxKB: 80, size: [494, 660] },
    { file: "step-3.webp", maxKB: 120, size: [671, 709] },
    { file: "step-4.webp", maxKB: 140, size: [672, 709] },
    { file: "step-5.webp", maxKB: 140, size: [634, 710] }
  ]
};

describe.each(["wheel", "tree"] as const)("the pictures of the %s", (name) => {
  it("are exactly the listed ones", () => {
    expect(readdirSync(dirOf(name)).sort()).toEqual(PICTURES[name].map(({ file }) => file));
  });

  it.each(PICTURES[name])("$file has its size and transparency, and is not heavier than $maxKB KB", ({ file, maxKB, size }) => {
    const bytes = readFileSync(`${dirOf(name)}/${file}`);
    // The header of a WebP with transparency: its flags at 20, its width and height less one at 24 and 27.
    expect(bytes.toString("latin1", 8, 16)).toBe("WEBPVP8X");
    expect(bytes.readUInt8(20) & 0x10).toBe(0x10);
    expect([bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]).toEqual(size);
    expect(bytes.length).toBeLessThanOrEqual(maxKB * 1024);
  });
});

describe("the tree's art", () => {
  it("knows each picture's address and size, so that the fruit is in its place before the tree is loaded", () => {
    const listed = PICTURES.tree.map(({ file, size: [width, height] }) => ({ src: `/assets/daily/tree/${file}`, width, height }));
    expect([...TREE_PICTURES].sort()).toEqual(listed.map(({ src }) => src));
    expect((["acorn", "fruit", "step-1", "step-2", "step-3", "step-4", "step-5"] as const).map(treePicture)).toEqual(listed);
  });
});
