import { expect, test } from "@playwright/test";

import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";

// The Weekly Cup's layer in a browser that draws scrollbars. Headless Chromium
// hides them; a player's desktop browser does not, and there the page losing
// its scrollbar would be seen as a jump. A file of its own, because the browser
// has to be started differently.

test.use({
  timezoneId: "Europe/Riga",
  locale: "en-GB",
  contextOptions: { reducedMotion: "reduce" },
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH === undefined ? {} : { executablePath: process.env.PW_CHROMIUM_PATH }),
    ignoreDefaultArgs: ["--hide-scrollbars"]
  }
});

test.skip(!CUP_RUN, CUP_RUN_NOTE);

const scrollbarWidth = (): number => window.innerWidth - document.documentElement.clientWidth;

test("opening the layer does not move the page under it", async ({ page }) => {
  // 1280x720 is a window the lobby is taller than: the page has a scrollbar to lose.
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockCup(page, STATES.registered);
  await page.goto("/");
  const branch = page.locator("[data-cup-branch]:visible");
  await expect(branch).toBeVisible();
  expect(await page.evaluate(scrollbarWidth), "this browser draws no scrollbar: the test would prove nothing").toBeGreaterThan(0);
  const settings = page.locator(".lobbyTopBar > :last-child");
  const before = await settings.boundingBox();

  await branch.click();
  await expect(page.locator(".cupArena")).toBeVisible();
  expect(await settings.boundingBox()).toEqual(before);
  if (process.env.CUP_SHOTS_DIR !== undefined) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.CUP_SHOTS_DIR}/desktop-with-scrollbar.png` });
  }
  // And the page still does not scroll behind the layer.
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 600);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.keyboard.press("Escape");
  await expect(page.locator(".cupArena")).toHaveCount(0);
  expect(await settings.boundingBox()).toEqual(before);
});

test("a window with no scrollbar gets no empty gutter", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockCup(page, STATES.registered);
  await page.goto("/");
  const branch = page.locator("[data-cup-branch]:visible");
  await expect(branch).toBeVisible();
  expect(await page.evaluate(scrollbarWidth)).toBe(0);
  await branch.click();
  await expect(page.locator(".cupArena")).toBeVisible();
  const panel = await page.locator(".cupPanel").boundingBox();
  expect((panel?.x ?? 0) + (panel?.width ?? 0)).toBe(1280 - 12);
});
