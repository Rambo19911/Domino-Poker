import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { MOVES_IN_ITS_FILE } from "../../lib/theme";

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

const leftAsTheyWere = MOVES_IN_ITS_FILE.flatMap((theme) => ["lobby", "mp-lobby", "sp-room", "mp-room"].map((screen) => `/assets/backgrounds/themes/${theme}/${screen}.svg`));

describe("the background of a screen", () => {
  it("is read from the stylesheets", () => {
    expect(pictures).toEqual(expect.arrayContaining(["/assets/backgrounds/lobby.svg", "/assets/seasons/winter/lobby.avif", ...leftAsTheyWere]));
  });

  it("has no motion inside its file, but for the themes named for it", () => {
    expect(pictures.filter(moves).sort()).toEqual(leftAsTheyWere.sort());
  });
});
