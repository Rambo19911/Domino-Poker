import { THEME_SLUGS } from "@domino-poker/shared";
import { expect, test, type Page } from "@playwright/test";

import { awayFromPlace, mixedLooks, watchLooks } from "./looks";
import { SCREENS, type Screen } from "./screens";

// A screen's background is a still picture, and what moves on it lies over it in elements of its own: each star
// and dash has to be where the picture has the place for it, however the window cuts the picture off.

for (const [name, screen] of Object.entries(SCREENS) as [string, Screen][])
  for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]] as const)
    test(`what moves on the background of ${name} lies on its picture at ${width}x${height}`, async ({ page }) => {
      test.skip(Boolean(screen.missing), screen.missing || undefined);
      await page.setViewportSize({ width, height });
      await screen.open(page);
      const layer = page.locator(`${screen.shell} > .backgroundMotion`);
      await expect(layer).toBeAttached({ timeout: 60_000 });
      const away = await awayFromPlace(layer);
      expect(away.length).toBeGreaterThan(10);
      expect(Math.max(...away)).toBeLessThan(0.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    });

/** The looks whose pictures stand still and have what moves on them in a layer. */
const LAYERED: readonly string[] = ["default", ...THEME_SLUGS, "crystal-cave"];

for (const [name, screen] of Object.entries(SCREENS) as [string, Screen][])
  test(`what moves on the background of ${name} goes with the look, from each to the next`, async ({ page }) => {
    test.skip(Boolean(screen.missing), screen.missing || undefined);
    await watchLooks(page);
    await screen.open(page);
    const layer = page.locator(`${screen.shell} > .backgroundMotion`);
    // The page is seen a moment before it hears anything.
    await page.evaluate(() => (document.documentElement.dataset.theme = "winter"));
    await expect(layer).toHaveCount(0, { timeout: 60_000 });
    await page.evaluate(() => delete document.documentElement.dataset.theme);
    await expect(layer).toHaveAttribute("data-look", "default", { timeout: 60_000 });
    for (const look of ["default", "bubbles", "confetti", "luminous", "pop-out", "rain", "twilight", "crystal-cave", "winter", "crystal-cave", "bubbles", "default"]) {
      // The picture's address and the layer in the first frame that is drawn with the look.
      const seen = await page.evaluate(
        ([shell, theme]) =>
          new Promise<readonly [string, readonly (string | undefined)[]]>((resolve) => {
            if (theme === "default") delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = theme;
            requestAnimationFrame(() => {
              const place = document.querySelector(shell!)!;
              resolve([getComputedStyle(place).backgroundImage, [...place.querySelectorAll<HTMLElement>(":scope > .backgroundMotion")].map(({ dataset }) => dataset.look)]);
            });
          }),
        [screen.shell, look]
      );
      expect(seen[0]).toContain(look === "default" ? "/assets/backgrounds/" : `/${look}/`);
      expect(seen[1], look).toEqual(LAYERED.includes(look) ? [look] : []);
    }
    expect(await mixedLooks(page)).toEqual([]);
  });

/** How many things move on the lobby's background in this look, of how many that could. */
const moving = (page: Page, look: string): Promise<readonly [running: number, all: number]> =>
  page.evaluate(async (theme) => {
    const layer = `.lobbyShell > .backgroundMotion[data-look="${theme}"]`;
    // Once, as it hears what the player wears, the page puts its own look on.
    while (document.querySelector(layer) === null) {
      document.documentElement.dataset.theme = theme;
      await new Promise(requestAnimationFrame);
    }
    const all = document.querySelector(layer)!.getAnimations({ subtree: true });
    return [all.filter(({ playState }) => playState === "running").length, all.length] as const;
  }, look);

for (const [who, reducedMotion, atmosphere] of [["the system asks for less motion", "reduce", "on"], ["the tests want it still", "no-preference", undefined]] as const)
  test.describe(`where ${who}`, () => {
    test.use({ contextOptions: { reducedMotion } });
    test("each theme of the Store stands still", async ({ page }) => {
      if (atmosphere !== undefined) await page.addInitScript((on) => void Object.assign(window, { __atmosphere: on }), atmosphere);
      await page.goto("/");
      await expect(page.locator(".lobbyShell > .backgroundMotion")).toBeAttached({ timeout: 60_000 });
      // The standard look goes on where the system asks for less motion, as it always has.
      const ofStandard = () => page.evaluate(() => [...new Set(document.querySelector(".lobbyShell > .backgroundMotion")!.getAnimations({ subtree: true }).map(({ playState }) => playState))]);
      await expect.poll(ofStandard).toEqual([atmosphere === undefined ? "paused" : "running"]);
      const goOn: string[] = [];
      for (const look of THEME_SLUGS) {
        const [running, all] = await moving(page, look);
        expect(all, `${look}: what stands still is somewhere on its way, and not at its end`).toBeGreaterThan(0);
        if (running > 0) goOn.push(`${look}: ${running} of ${all}`);
      }
      expect(goOn).toEqual([]);
    });
  });
