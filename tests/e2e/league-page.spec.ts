import { league } from "@domino-poker/shared";
import { expect, test } from "@playwright/test";

import { PUBLIC_DOCUMENTS } from "../../apps/web/lib/publicDocuments";
import { layoutOf, PAGE_SIZES, seePictures } from "./public-page";

// The public page about the weekly league, as a browser without JavaScript and a crawler get it from the running site. It is
// in every build and in every language of the game.
//
// The page's head, structured data and place in the sitemap are held by the specs of every public page (`metadata`,
// `structured-data`, `crawler-files`, `discoverability`), which read the same registry. Here is only what is this page's own.

const PAGES = PUBLIC_DOCUMENTS.filter((doc) => doc.page === "league");
const { rounds, groupSize, bestUp } = league.LEAGUE_CONFIG;

test.describe("the public page about the weekly league", () => {
  test.use({ javaScriptEnabled: false });

  test("says in English what the league is and its rules with the game's numbers, and leads into the game at the league", async ({ page }) => {
    const response = await page.goto("/en/league");
    expect(response?.status()).toBe(200);
    expect(PAGES).toHaveLength(21);
    await expect(page.locator("h1")).toHaveText(["Weekly League"]);
    const main = page.locator("main.publicMain");
    await expect(main).toContainText(`you play ${rounds} rounds a day against bots`);
    await expect(main).toContainText(`It has up to ${groupSize} players.`);
    await expect(main).toContainText(`only the best ${bestUp} of those with enough points go up`);
    await expect(main.locator(".publicPlayCta a")).toHaveText("Open the league");
    await expect(main.locator(".publicPlayCta a")).toHaveAttribute("href", "/#league");
    await expect(page.locator('.publicNav a[aria-current="page"]')).toHaveText(["Weekly League"]);
    await seePictures(page, 1);
  });

  for (const viewport of PAGE_SIZES) {
    test(`at ${viewport.width}x${viewport.height} it is no wider than the screen, and its words and its picture lie clear of each other`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const { path } of PAGES) {
        await page.goto(path);
        const seen = await layoutOf(page);
        expect(seen, path).toEqual({ many: expect.any(Number), wider: 0, outside: [], over: [] });
        expect(seen.many, path).toBeGreaterThan(25);
      }
      await seePictures(page, 1);
    });
  }
});

// A row of the menu more is a row of the page less, on every page. Windows takes 15 pixels of the window for its scroll bar.
for (const width of [1366, 1920]) {
  test(`the brand, the menu and the languages stand in one row at ${width}, in every language, whichever page is open`, async ({ page }) => {
    // Some fifty pages one after another, and beside other tests a second each.
    test.setTimeout(120_000);
    await page.setViewportSize({ width: width - 15, height: 768 });
    const rows: Record<string, number> = {};
    for (const { path } of PUBLIC_DOCUMENTS) {
      await page.goto(path);
      rows[path] = await page.locator(".publicHeader").evaluate((header) => {
        const middles = [...header.querySelectorAll(".publicBrand, .publicNav li, .publicLangLink:not(details *), summary")].map((part) => part.getBoundingClientRect()).map(({ top, height }) => top + height / 2);
        return Math.max(...middles) - Math.min(...middles) < 10 ? 1 : 2;
      });
    }
    expect(Object.entries(rows).filter(([, many]) => many > 1)).toEqual([]);
  });
}

test("a guest who opens the league from its page is asked in the game to register", async ({ page }) => {
  await page.goto("/en/league");
  await page.locator(".publicPlayCta a").click();
  await expect(page).toHaveURL(/\/#league$/u);
  await expect(page.getByRole("dialog")).toContainText("Register");
});
