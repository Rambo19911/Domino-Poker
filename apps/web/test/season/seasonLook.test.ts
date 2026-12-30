// @vitest-environment happy-dom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { SEASON_LOOKS } from "@domino-poker/shared";
// The server's dependency (avatars), borrowed: it reads how large a picture is.
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";

import { themeArt } from "../../lib/store/shopArt";
import { SCENE_LOOKS, type SceneLook } from "../../lib/theme";

/**
 * The look of a season, and of the Cave, is a stylesheet and a folder of pictures. What the stylesheet leaves out is not seen as a fault:
 * the screen is drawn in the standard green there. So it is asked here as the browser asks it.
 */

const web = join(import.meta.dirname, "../..");
const read = (...path: string[]): string => readFileSync(join(web, ...path), "utf8");
const tokens = read("styles", "tokens.css");

/** Each screen by its shell, and the picture that is its background. */
const SCREENS = { ".lobbyShell": "lobby", ".mpLobby": "mp-lobby", ".gameShell.spRoomBg": "sp-room", ".gameShell.mpRoomBg": "mp-room" } as const;
type Shell = keyof typeof SCREENS;
const SHELLS = Object.keys(SCREENS) as readonly Shell[];

/** How large a picture is, and how many KB of 1024 bytes it may weigh. */
type Files = Readonly<Record<string, { readonly size: readonly [number, number] | undefined; readonly maxKB: number }>>;
const FILES: Files = {
  ...Object.fromEntries(Object.values(SCREENS).flatMap((name) => [[`${name}.avif`, { size: [1920, 1080], maxKB: 220 }], [`${name}-phone.avif`, { size: [1080, 1920], maxKB: 120 }]])),
  "cap.avif": { size: undefined, maxKB: 65 },
  // Taken from the game by tests/e2e/season-shots.spec.ts.
  "look-cup.avif": { size: [960, 468], maxKB: 30 },
  "look-table.avif": { size: [960, 468], maxKB: 30 },
  "drift-1.avif": { size: [384, 192], maxKB: 40 },
  "drift-2.avif": { size: [384, 192], maxKB: 40 }
};
/** In the Cave a screen has walls and near crystals of its own besides, and what floats across it is seen five times as large as what falls in a season. */
const CAVE_FILES: Files = {
  ...FILES,
  "drift-1.avif": { size: [768, 384], maxKB: 40 },
  "drift-2.avif": { size: [768, 384], maxKB: 40 },
  ...Object.fromEntries(
    ["lobby-left", "lobby-right", "lobby-near-left", "lobby-near-right", "mp-lobby-left", "mp-lobby-right", "mp-lobby-boat", "mp-lobby-near-right", "sp-room-ring", "sp-room-near-left", "sp-room-near-right", "mp-room-left", "mp-room-right", "mp-room-near-right"].map((name) => [`${name}.avif`, { size: undefined, maxKB: 120 }])
  )
};
const filesOf = (look: SceneLook): Files => (look === "crystal-cave" ? CAVE_FILES : FILES);

/** What Twilight, a look that is sold, says of a screen: every colour the standard look would show through otherwise. */
function toldByTwilight(shell: Shell): readonly string[] {
  const blocks = [...tokens.matchAll(/\[data-theme="twilight"\] ([^{]+) \{([^}]+)\}/gu)].filter(([, selector]) => selector === shell);
  return blocks.flatMap(([, , body]) => [...body!.matchAll(/(--[\w-]+):/gu)].map(([, name]) => name!));
}

/** The page in a season's look, with nothing but these stylesheets. */
function wear(season: SceneLook, ...sheets: readonly string[]): (shell: Shell | "html" | ".glass", token: string) => string {
  document.documentElement.dataset.theme = season;
  document.head.innerHTML = `<style>${sheets.join("\n")}</style>`;
  document.body.innerHTML = SHELLS.map((shell) => `<main class="${shell.replaceAll(".", " ").trim()}"></main>`).join("") + '<section class="glass"></section>';
  return (place, token) => getComputedStyle(document.querySelector(place)!).getPropertyValue(token).trim();
}

afterEach(() => {
  delete document.documentElement.dataset.theme;
  document.head.innerHTML = document.body.innerHTML = "";
});

it("winter is ready", () => {
  expect(SEASON_LOOKS).toContain("winter");
});

it("spring is ready", () => {
  expect(SEASON_LOOKS).toContain("spring");
});

describe.each(SCENE_LOOKS)("the look of %s", (season) => {
  const css = (): string => read("styles", "seasons", `${season}.css`);
  const folder = join(web, "public", "assets", "seasons", season);

  it("is in the game's styles, before what a window is made of", () => {
    const sheets = [...read("app", "globals.css").matchAll(/@import "\.\.\/styles\/([\w/-]+)\.css"/gu)].map(([, name]) => name);
    expect(sheets).toContain(`seasons/${season}`);
    expect(sheets.indexOf(`seasons/${season}`)).toBeGreaterThan(sheets.indexOf("tokens"));
  });

  it.each(SHELLS)("says of %s itself all that a look has to say", (shell) => {
    const own = wear(season, css());
    const asked = toldByTwilight(shell);
    expect(asked.length).toBeGreaterThan(11);
    // The last two are asked of a season only: the light behind the objects, and the light on what lies in the corners.
    expect([...asked, "--decor-deep", "--corner-light"].filter((token) => own(shell, token) === "")).toEqual([]);
  });

  it("says each colour twice alike: whole, and as the three numbers that are made see-through", () => {
    const own = wear(season, css());
    for (const shell of SHELLS)
      for (const token of toldByTwilight(shell).filter((name) => name.endsWith("-rgb") && !name.startsWith("--wheel"))) {
        const [whole, numbers] = [own(shell, token.replace("-rgb", "")), own(shell, token)];
        expect(whole.match(/[\da-f]{2}/gu)?.map((part) => parseInt(part, 16)).join(" "), `${shell} ${token}`).toBe(numbers);
      }
  });

  it("has boxes of its own colour in windows and at the tables, no lighter than the standard ones: words on them are read as well", () => {
    const own = wear(season, css());
    const shade = (hex: string): readonly number[] => hex.match(/[\da-f]{2}/gu)!.map((part) => parseInt(part, 16));
    /** How much light a colour gives back, as the contrast of words is counted. */
    const light = (hex: string): number => shade(hex).map((part) => part / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)).reduce((sum, part, at) => sum + part * [0.2126, 0.7152, 0.0722][at]!, 0);
    for (const token of ["--overlay", "--dialog-surface"]) {
      const standard = new RegExp(`${token}: (#[\\da-f]{6});`, "u").exec(tokens)![1]!;
      expect(own("html", token), token).toMatch(/^#[\da-f]{6}$/u);
      expect(own("html", token), token).not.toBe(standard);
      expect(light(own("html", token)), token).toBeLessThanOrEqual(light(standard));
    }
    expect(shade(own("html", "--overlay")).join(" ")).toBe(own("html", "--overlay-rgb"));
  });

  it("has a place of its own behind each screen, and another drawing of it for a window that is higher than wide", () => {
    const drawn = [...css().matchAll(/--bg-([\w-]+): url\("([^"]+)"\)/gu)].map(([, screen, url]) => [screen!.replace("lobby-phone", "lobby"), url!] as const);
    const upright = css().slice(css().indexOf("@media (orientation: portrait)"));
    for (const name of Object.values(SCREENS)) {
      expect(drawn.map(([, url]) => url)).toContain(`/assets/seasons/${season}/${name}.avif?v=1`);
      expect(upright).toContain(`--bg-${name}: url("/assets/seasons/${season}/${name}-phone.avif?v=1")`);
    }
    expect(drawn).toHaveLength(8);
  });

  it("is shown in the Store by two views of the game in it, not by its bare scenes", () => {
    const { lobby, table } = themeArt(`reward.theme.${season}`);
    const shown = [lobby, table].map(({ src }) => src.replace(`/assets/seasons/${season}/`, "").replace(/\?v=\d+$/u, ""));
    expect(shown).toEqual(["look-cup.avif", "look-table.avif"]);
    expect([lobby.scrim, table.scrim]).toEqual([0, 0]);
  });

  it("leaves something on a window, which a narrow window works out anew for itself", () => {
    const own = wear(season, css());
    for (const place of ["html", ".glass"] as const) {
      expect(own(place, "--cap-image")).toBe(`url("/assets/seasons/${season}/cap.avif?v=1")`);
      for (const token of ["--cap-slice", "--cap-width", "--cap-outset", "--cap-top", "--cap-bottom", "--cap-side", "--frame-line", "--window-line"]) expect(own(place, token), `${place} ${token}`).not.toBe("");
    }
    // Every length gets smaller with the screen.
    const capped = css().match(/--cap-(?:width|top|bottom|side):[^;]+/gu)!.join(" ");
    expect(capped.match(/\d+px(?! \* var\(--cap-scale\))/gu)?.filter((length) => length !== "0px") ?? []).toEqual([]);
  });

  it("has all its pictures, and no others, each of its size and none too heavy", async () => {
    const files = filesOf(season);
    expect(readdirSync(folder).sort()).toEqual(Object.keys(files).sort());
    for (const [name, { size, maxKB }] of Object.entries(files)) {
      const { width, height } = await sharp(join(folder, name)).metadata();
      if (size !== undefined) expect([width, height], name).toEqual(size);
      expect(statSync(join(folder, name)).size, name).toBeLessThanOrEqual(maxKB * 1024);
    }
  });

  it("asks for its pictures only while it is on", () => {
    const rules = [...css().replace(/\/\*[\s\S]*?\*\//gu, "").matchAll(/([^{}]+)\{[^{}]*\}/gu)].flatMap(([, selectors]) => selectors!.split(/,(?![^(]*\))/u).map((selector) => selector.trim()));
    expect(rules.length).toBeGreaterThan(5);
    expect(rules.filter((selector) => !selector.startsWith(`[data-theme="${season}"]`))).toEqual([]);
  });
});
