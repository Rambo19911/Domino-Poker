import { expect, test } from "@playwright/test";

import { readings } from "./readable";

for (const theme of ["the standard look", "bubbles"]) {
  test(`every word of the 404 page can be read in ${theme}, and it leads back to the game`, async ({ page }) => {
    await page.addInitScript((kept) => localStorage.setItem("domino-poker-theme", kept), theme);
    // The page is words and a link, and needs no script of Next's; its development server sometimes sends this page's cut short, which empties the page.
    await page.route(/\/_next\/static\/.*\.js(?:\?|$)/u, (route) => route.abort());
    await page.goto("/no-such-page");
    await page.evaluate(() => document.fonts.ready);

    const words = await readings(page, page.locator("main *"));
    expect(words).toHaveLength(3);
    for (const { words: text, contrast } of words) expect.soft(contrast, text).toBeGreaterThanOrEqual(4.5);

    await expect(page.getByRole("link")).toHaveAttribute("href", "/");
  });
}
