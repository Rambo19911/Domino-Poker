import { expect, test } from "@playwright/test";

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
      const away = await layer.evaluate((motion) => {
        const place = motion.parentElement!.getBoundingClientRect();
        // The picture is 1600 x 900 and lies `center / cover`.
        const unit = Math.max(place.width / 1600, place.height / 900);
        return [...motion.querySelectorAll(".backgroundLight, .backgroundPiece")].map((thing) => {
          const box = thing.getBoundingClientRect();
          const told = (property: string): number => Number(getComputedStyle(thing).getPropertyValue(property));
          // A light is told by its middle, a piece of the picture by its corner.
          const middle = [told("--x") + told("--wide") / 2, told("--y") + told("--high") / 2];
          const [x, y] = [place.x + place.width / 2 + (middle[0]! - 800) * unit, place.y + place.height / 2 + (middle[1]! - 450) * unit];
          return Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y);
        });
      });
      expect(away.length).toBeGreaterThan(10);
      expect(Math.max(...away)).toBeLessThan(0.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    });
