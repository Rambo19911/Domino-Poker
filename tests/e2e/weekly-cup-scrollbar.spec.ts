import { expect, test } from "@playwright/test";

import { CUP_RUN, CUP_RUN_NOTE, mockCup, STATES } from "./cup-mocks";

// The lobby and the layers over it in a browser that draws scrollbars. Headless Chromium hides them;
// a player's desktop browser does not, and its white bar cut into the page's edge. A file of its own,
// because the browser has to be started differently.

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

/** How wide the scrollbars are that stand beside something higher than its place. */
const drawnBars = (): number[] =>
  [document.documentElement, ...document.querySelectorAll<HTMLElement>("body *")]
    .filter((element) => element.scrollHeight > element.clientHeight && /auto|scroll|visible/.test(getComputedStyle(element).overflowY))
    .map((element) => (element === document.documentElement ? window.innerWidth : element.offsetWidth - element.clientLeft * 2) - element.clientWidth)
    .filter((width) => width > 0);

for (const branch of ["cup", "boss"] as const) {
  test(`no scrollbar is drawn in the lobby and in the ${branch} layer, and both still scroll`, async ({ page }) => {
    // The lobby and both layers are higher than this window.
    await page.setViewportSize({ width: 390, height: 560 });
    await mockCup(page, STATES.registered);
    await page.goto("/");
    await expect(page.locator(`[data-${branch}-branch]:visible`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)).toBe(true);
    expect(await page.evaluate(drawnBars)).toEqual([]);

    await page.locator(`[data-${branch}-branch]:visible`).click();
    const layer = page.locator(".cupArena");
    await expect(layer).toBeVisible();
    expect(await page.evaluate(drawnBars)).toEqual([]);
    const body = layer.locator(".cupBody");
    await body.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  });
}

test("opening the layer does not move the page under it", async ({ page }) => {
  // 1280x720 is a window the lobby is taller than.
  await page.setViewportSize({ width: 1280, height: 720 });
  await mockCup(page, STATES.registered);
  await page.goto("/");
  const branch = page.locator("[data-cup-branch]:visible");
  await expect(branch).toBeVisible();
  const settings = page.locator(".lobbyTopBar > :last-child");
  const before = await settings.boundingBox();

  await branch.click();
  await expect(page.locator(".cupArena")).toBeVisible();
  expect(await settings.boundingBox()).toEqual(before);
  const panel = await page.locator(".cupPanel").boundingBox();
  expect((panel?.x ?? 0) + (panel?.width ?? 0)).toBe(1280 - 12);
  if (process.env.CUP_SHOTS_DIR !== undefined) {
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.CUP_SHOTS_DIR}/desktop-with-scrollbar.png` });
  }
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 600);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.keyboard.press("Escape");
  await expect(page.locator(".cupArena")).toHaveCount(0);
  expect(await settings.boundingBox()).toEqual(before);
});
