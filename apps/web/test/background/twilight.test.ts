import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { starPictures, type BackgroundScreen } from "../../lib/background/motion";

describe("the stars of the twilight", () => {
  it.each(["lobby", "mp-lobby", "sp-room", "mp-room"] satisfies BackgroundScreen[])("are spread over their three pictures so that the sky of %s never grows brighter or darker as a whole", (screen) => {
    const light = starPictures(screen).map((path) => {
      const svg = readFileSync(join(import.meta.dirname, "../../public", path.split("?")[0]!), "utf8");
      const dots = [...svg.matchAll(/ r="([\d.]+)"(?: opacity="([\d.]+)")?/gu)].map(([, r, strength]) => Number(r) ** 2 * Number(strength ?? 1));
      expect(dots.length).toBeGreaterThan(300);
      return dots.reduce((all, one) => all + one, 0);
    });
    expect(light).toHaveLength(3);
    expect(Math.max(...light) / Math.min(...light)).toBeLessThan(1.1);
  });
});
