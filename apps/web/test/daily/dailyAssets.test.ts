import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const WHEEL_DIR = fileURLToPath(new URL("../../public/assets/daily/wheel", import.meta.url));

/** The pictures of the wheel. 1 KB = 1024 bytes. */
const FILES = [
  { file: "chest.webp", maxKB: 20, size: [218, 239] },
  { file: "disc.webp", maxKB: 90, size: [768, 768] },
  { file: "hub.webp", maxKB: 20, size: [240, 240] },
  { file: "pointer.webp", maxKB: 20, size: [132, 220] },
  { file: "respin.webp", maxKB: 30, size: [249, 249] },
  { file: "rim.webp", maxKB: 70, size: [768, 768] },
  { file: "ring.webp", maxKB: 80, size: [512, 512] }
] as const;

describe("the wheel's pictures", () => {
  it("are exactly the listed ones", () => {
    expect(readdirSync(WHEEL_DIR).sort()).toEqual(FILES.map(({ file }) => file));
  });

  it.each(FILES)("$file has its size and transparency, and is not heavier than $maxKB KB", ({ file, maxKB, size }) => {
    const bytes = readFileSync(`${WHEEL_DIR}/${file}`);
    // The header of a WebP with transparency: its flags at 20, its width and height less one at 24 and 27.
    expect(bytes.toString("latin1", 8, 16)).toBe("WEBPVP8X");
    expect(bytes.readUInt8(20) & 0x10).toBe(0x10);
    expect([bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1]).toEqual(size);
    expect(bytes.length).toBeLessThanOrEqual(maxKB * 1024);
  });
});
