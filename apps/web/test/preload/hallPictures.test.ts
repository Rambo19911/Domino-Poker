// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { hallPictures } from "../../lib/preload/drawnPictures";
import { THEME_SLUGS } from "@domino-poker/shared";

/** The hall is drawn by the stylesheet alone (`teams.css`), so that is asked for its pictures: in the look that is on. */

const styles = readFileSync(join(import.meta.dirname, "../../styles/teams.css"), "utf8");

beforeEach(() => {
  document.head.innerHTML = `<style>${styles}</style>`;
});
afterEach(() => {
  document.head.innerHTML = "";
  delete document.documentElement.dataset.theme;
});

// The mask that colours the marble comes second in a browser: here a part drawn beside an element has none (tests/e2e/teams-ahead.spec.ts).

it.each([
  [undefined, "/assets/teams/hall/standard.avif"],
  ["winter", "/assets/teams/hall/winter.avif"],
  ["autumn", "/assets/teams/hall/autumn.avif"],
  ["crystal-cave", "/assets/teams/hall/crystal-cave.avif"],
  [THEME_SLUGS[0], "/assets/decor/base/stand.avif"]
])("in the look %s it is %s", (look, picture) => {
  if (look !== undefined) document.documentElement.dataset.theme = look;
  expect(hallPictures()).toEqual([picture]);
  expect(document.querySelector(".teamsLayer"), "nothing of it stays on the page").toBeNull();
});
