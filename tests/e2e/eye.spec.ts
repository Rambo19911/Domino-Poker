import { expect, type Page } from "@playwright/test";

import { dealt, MATE, OPENER, OWNER, played, STRANGER, threeOpen, untilTurnOf } from "../../apps/web/test/eye/games";
import { CUP_RUN, CUP_RUN_NOTE } from "./cup-mocks";
import { openBots, openCup, openRoom, playsUntil, pressBack, startBots, type Looks } from "./eye-tables";
import { test } from "./strong-computer";

// A tile opened with Crystal Eye as a browser draws it: that it has a place on every screen, and that its light comes and
// goes. Who sees what of it is held by apps/web/test/eye. The Weekly Cup's part runs with CUP_E2E=1.

const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 390, height: 844 }
] as const;
/** Their team has the Eye: what it is drawn with is at hand on every page of the table. */
const LOOKS: Looks = { [OPENER]: { crest: { code: "3-7-12-4-11-2-v1", setting: 20 } }, [OWNER]: { back: "back.crimson-deco" } };
const TABLES = [
  { where: "in a room", open: openRoom, isRun: true },
  { where: "in the cup", open: openCup, isRun: CUP_RUN }
] as const;

test.use({ locale: "en-GB", contextOptions: { reducedMotion: "no-preference" }, serviceWorkers: "block" });

/** Every pair of opened tile and something else of the table that lie over each other, and each that is not wholly on the screen. */
const lieBadly = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((one) => one.checkVisibility());
    const tiles = all(".eyedTile:not(.eyedOwn)");
    const others = all(".hiddenTile, .revealedTile, .humanTileButton, .mpmHandTile, .playerProfileWrap, .mpmProfileWrap, .mpmBadge, .statsLine, .mpmSummary, .infoPanel, .bidDialog").filter((one) => one.closest(".eyedTile") === null || tiles.includes(one));
    const name = (one: HTMLElement) => one.dataset.eyed ?? one.className;
    return tiles.flatMap((tile) => {
      const at = tile.getBoundingClientRect();
      const isOff = at.left < 0 || at.top < 0 || at.right > innerWidth || at.bottom > innerHeight;
      const over = others.filter((other) => {
        const its = other.getBoundingClientRect();
        return other !== tile && Math.min(at.right, its.right) - Math.max(at.left, its.left) > 1 && Math.min(at.bottom, its.bottom) - Math.max(at.top, its.top) > 1;
      });
      return [...(isOff ? [`${name(tile)} is not on the screen`] : []), ...over.map((other) => `${name(tile)} lies over ${name(other)}`)];
    });
  });

const moves = (page: Page) => page.addInitScript(() => void ((window as { __atmosphere?: string }).__atmosphere = "on"));

const start = untilTurnOf(OPENER, dealt());

for (const { where, open, isRun } of TABLES) {
  test.describe(where, () => {
    test.skip(!isRun, CUP_RUN_NOTE);

    for (const { width, height } of SIZES) {
      test(`three opened tiles at one seat have room, at whichever side of the table: ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        for (const seat of [OPENER, MATE, STRANGER, OWNER] as const) {
          await open(page, threeOpen(), seat, LOOKS);
          await expect(page.locator(".eyedTile")).toHaveCount(3);
          expect([seat, await lieBadly(page)]).toEqual([seat, []]);
        }
      });
    }

    test("the eye of light opens over the tile and is gone, and closes over it as it is played", async ({ page }) => {
      await moves(page);
      const lights = page.locator(".eyeOfLight");
      const [before, after] = played(start);

      const tellStranger = await open(page, start, STRANGER, LOOKS);
      tellStranger(before);
      await expect(lights).toHaveCount(1);
      await expect(page.locator(".eyeOfLight, .eyePool, [data-opens]")).toHaveCount(0);
      await expect(page.locator(".eyedTile .eyeSign")).toBeVisible();
      await expect(page.locator(".eyedTile :is(.dominoTile, .pip)")).toHaveCount(0);

      // The mate of who opened it looks through the tile, and no back is left behind the glass.
      const tellMate = await open(page, start, MATE, LOOKS);
      tellMate(before);
      await expect(lights).toHaveCount(1);
      await expect(lights).toHaveCount(0);
      await expect(page.locator(".eyedFace .dominoTile")).toBeVisible();
      await expect(page.locator(".eyedBack .hiddenTile")).toBeHidden();

      tellMate(after);
      await expect(page.locator(".eyeScene")).not.toHaveCount(0);
      await expect(page.locator(".eyeScene, .eyedTile")).toHaveCount(0);
    });
  });
}

for (const [where, at] of [["against bots", "plain"], ["at the Boss Arena", "arena"]] as const) {
  for (const { width, height } of SIZES) {
    test(`${where} an opened tile has room beside each of them, also while the bid is asked for: ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openBots(page, at);
      for (const seat of [1, 2, 3] as const) {
        // Loaded again, the page deals anew.
        if (seat > 1) await page.reload();
        await startBots(page, at);
        await expect(page.locator(".eyedTile")).toHaveCount(0);
        await pressBack(page, { seat, back: 2 });
        await expect(page.locator(".eyedTile .eyedFace")).toHaveCount(1);
        expect([seat, await lieBadly(page)]).toEqual([seat, []]);
      }
    });
  }
}

test("against bots the eye of light opens over the tile and is gone, and closes over it as the bot plays it", async ({ page }) => {
  test.setTimeout(150_000);
  await moves(page);
  await openBots(page, "plain");
  await startBots(page, "plain");
  const lights = page.locator(".eyeOfLight");
  const scene = page.locator(".eyeScene");
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName(`${location.origin}/assets/teams/eye/eye.webp`).length)).toBeGreaterThan(0);
  await pressBack(page, { seat: 1, back: 2 });
  await expect(lights).toHaveCount(1);
  await expect(lights).toHaveCount(0);
  await expect(page.locator(".eyedFace .dominoTile")).toBeVisible();
  await expect(page.locator(".eyedBack .hiddenTile")).toBeHidden();
  await playsUntil(page, async () => (await scene.count()) > 0);
  await expect(page.locator(".eyeScene, .eyedTile")).toHaveCount(0);
});
