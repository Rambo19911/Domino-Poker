import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// A background with motion inside its file is drawn again whole, filters and all, in every frame: at 3840x2160 the
// lobby had 23 frames a second on a computer twice as strong as many players have. So the picture stands still, and
// what moves on it is moved by the graphics card (components/background/BackgroundMotion.tsx).

const web = join(import.meta.dirname, "../..");
const styles = (folder: string): string =>
  readdirSync(join(web, folder), { withFileTypes: true })
    .map((entry) => (entry.isDirectory() ? styles(join(folder, entry.name)) : readFileSync(join(web, folder, entry.name), "utf8")))
    .join("\n");

/** Every picture a stylesheet gives a screen as its background, in any look. */
const pictures = [...new Set([...styles("styles").matchAll(/--bg-[\w-]+:\s*url\("([^"?]+)/gu)].map(([, path]) => path!))];
const moves = (path: string): boolean => path.endsWith(".svg") && /@keyframes|<animate|<set[\s>]/u.test(readFileSync(join(web, "public", path), "utf8"));

/** Not made anew yet. This list only gets shorter. */
const STILL_TO_DO = [
  ...["mp-lobby", "sp-room", "mp-room"],
  ...["bubbles", "confetti", "luminous", "pop-out", "rain", "twilight"].flatMap((theme) => ["lobby", "mp-lobby", "sp-room", "mp-room"].map((screen) => `themes/${theme}/${screen}`))
].map((name) => `/assets/backgrounds/${name}.svg`);

describe("the background of a screen", () => {
  it("is read from the stylesheets", () => {
    expect(pictures).toEqual(expect.arrayContaining(["/assets/backgrounds/lobby.svg", "/assets/seasons/winter/lobby.avif", ...STILL_TO_DO]));
  });

  it("has no motion inside its file", () => {
    expect(pictures.filter(moves).sort()).toEqual([...STILL_TO_DO].sort());
  });
});
