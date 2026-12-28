import { expect, test } from "@playwright/test";

import { mockUpdate, openAt } from "./update-mocks";

// The lobby's background is a still picture, and what moves on it lies over it in elements of its own: each
// star and dash has to be where the picture has the place for it, however the window cuts the picture off.

for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]] as const)
  test(`what moves on the lobby's background lies on its picture at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockUpdate(page, { signedIn: true });
    await openAt(page, "lobby");
    const away = await page.locator(".lobbyShell").evaluate((shell) => {
      const screen = shell.getBoundingClientRect();
      // The picture is 1600 x 900 and lies `center / cover`.
      const unit = Math.max(screen.width / 1600, screen.height / 900);
      return [...shell.querySelectorAll(".backgroundLight")].map((light) => {
        const box = light.getBoundingClientRect();
        const told = (name: string): number => Number(getComputedStyle(light).getPropertyValue(name));
        const [x, y] = [screen.x + screen.width / 2 + (told("--x") - 800) * unit, screen.y + screen.height / 2 + (told("--y") - 450) * unit];
        return Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y);
      });
    });
    expect(away.length).toBeGreaterThan(30);
    expect(Math.max(...away)).toBeLessThan(0.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
